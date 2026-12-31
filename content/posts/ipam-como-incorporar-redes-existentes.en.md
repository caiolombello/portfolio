---
title: 'Bringing existing networks into IPAM'
description: >-
  The new pool has no idea an old VPC already uses that block. Classify the
  legacy networks, choose between importing, reserving and ignoring, and avoid
  the Terraform plan that recreates the VPC.
author: Caio Barbieri
category: AWS networking and governance
tags:
  - AWS
  - IPAM
  - VPC
  - Terraform
  - Migration
date: '2027-01-04'
published: true
coverImage: /images/posts/ipam-redes-existentes/capa.webp
---
The production pool has `10.0.0.0/14` provisioned and a single allocation: the `/20` of the payments VPC. The dashboard shows almost all of the space as free. But the billing VPC has been using `10.1.0.0/16` since before IPAM existed. The pool doesn't know about it and, as far as the pool is concerned, that `/16` can still be handed to another team.

The [pool hierarchy](/blog/ipam-multi-account-hierarquia-de-pools.en) from this series took care of new VPCs. This post is about the old ones: how to record the space they occupy without recreating anything, and what to do with the ones that don't fit the design.

The example is synthetic: accounts, IDs, names and addresses are fictional.

## Discovered is not allocated

With the AWS Organizations integration, IPAM discovers the VPCs in the member accounts and lists them under *Resources*. That doesn't mean their space is protected. The [documentation](https://docs.aws.amazon.com/vpc/latest/ipam/monitor-cidr-compliance-ipam.html) separates the states:

| State | Has an allocation in the pool? | Checks overlap? | Checks the pool rules? |
| --- | --- | --- | --- |
| `managed` | Yes | Yes | Yes |
| `unmanaged` | No | Yes | No |
| `ignored` | No | No | No |

The billing VPC is `unmanaged`: visible, but without an allocation. The guarantee given by the API that hands out blocks has the same boundary. [`AllocateIpamPoolCidr`](https://docs.aws.amazon.com/AWSEC2/latest/APIReference/API_AllocateIpamPoolCidr.html) promises that the returned CIDR won't overlap with other *allocations from the same pool*. It says nothing about VPCs that IPAM has merely discovered.

The goal of the migration, then, is to turn used space into allocated space. Whether each network has the right size, location or owner is a later discussion.

## Three ways to record an old network

**Import.** With `auto_import` on, the pool looks for resources inside its range and creates the allocations. The VPC becomes `managed` and isn't changed. The [import rules](https://docs.aws.amazon.com/vpc/latest/ipam/create-top-ipam.html) have practical consequences:

- the pool needs a locale, so the root pool in this example imports nothing;
- the import happens even if the VPC breaks the pool rules, and it may then be marked noncompliant;
- among overlapping CIDRs, only the largest is imported;
- among identical CIDRs, one is picked at random;
- a CIDR that overlaps an existing allocation isn't imported;
- the import takes some time, and that page gives no figure.

**Reserve.** A [manual allocation](https://docs.aws.amazon.com/vpc/latest/ipam/manually-allocate-ipam.html) occupies a block without tying it to a resource. The documentation mentions representing on-premises networks, which IPAM has no way to discover. For a VPC it comes at a cost: since the space is already allocated, the reservation blocks a later import until you remove it.

**Ignore.** Marking the VPC as `ignored` [returns any space allocated to it to the pool](https://docs.aws.amazon.com/vpc/latest/ipam/change-monitoring-state-ipam.html) and turns off the overlap check. It is the opposite of protection. It suits networks that will never be routed alongside the others, such as default VPCs nobody uses. If the default VPC can be deleted, deleting it is better.

My choice for the example: import every VPC, reserve only what isn't a VPC, and ignore by exception, with the reason written down.

## The example inventory

The network account (`111111111111`) administers IPAM. The VPCs live in the production (`222222222222`) and nonproduction (`333333333333`) accounts, plus one VPC in the network account itself. All of them are in `sa-east-1`.

| VPC | CIDR | Situation |
| --- | --- | --- |
| `payments-prod` | `10.0.16.0/20` | Created from the `prod` pool, already managed |
| `billing-prod` | `10.1.0.0/16` | Inside the `prod` pool |
| `reports-prod` | `10.2.0.0/25` | Inside the pool, smaller than the `/24` allowed |
| `catalog-prod` | `10.2.64.0/20` | Same block as `catalog-copy` |
| `catalog-copy` | `10.2.64.0/20` | Copy created in the nonproduction account |
| `tools-dev` | `10.3.0.0/20` | Development inside the production block |
| `old-prod`, `old-dev`, `old-egress` | `10.240.0.0/16` to `10.242.0.0/16` | Outside the regional pools |
| `partner` | `172.20.0.0/16` | Outside even the root |
| `default-prod`, `default-dev` | `172.31.0.0/16` | Default VPCs, identical to each other |

The three `old-*` VPCs are the networks from the [first post in the series](/blog/hub-and-spoke-aws-caminho-do-trafego.en), created before there was an addressing plan. There is also a data center on `10.200.0.0/16`, which no AWS API will list.

With twelve rows, a table is enough. With three hundred, I'd rather have a script do the classification, because it will be repeated until the pending list is empty. The script below reads the output of [`get-ipam-resource-cidrs`](https://docs.aws.amazon.com/cli/latest/reference/ec2/get-ipam-resource-cidrs.html), doesn't call AWS and changes nothing:

```python
import json
import sys
from ipaddress import ip_network

# Environment pools and the blocks of the legacy pool, by Region.
POOLS = {
    ("sa-east-1", "prod"): ["10.0.0.0/14"],
    ("sa-east-1", "nonprod"): ["10.4.0.0/14"],
    ("sa-east-1", "shared"): ["10.8.0.0/14"],
    ("sa-east-1", "legacy"): ["10.240.0.0/14", "172.20.0.0/16"],
}
NETMASKS = range(16, 25)  # /16 to /24, the rule in the environment pools


def network(vpc):
    return ip_network(vpc["ResourceCidr"])


def pool_for(vpc):
    for (region, name), blocks in POOLS.items():
        if region == vpc["ResourceRegion"]:
            if any(network(vpc).subnet_of(ip_network(b)) for b in blocks):
                return name
    return None


def classify(vpc, everything):
    others = [v["ResourceId"] for v in everything
              if v["ResourceId"] != vpc["ResourceId"] and network(v).overlaps(network(vpc))]
    pool = pool_for(vpc)
    tags = {t["Key"]: t["Value"] for t in vpc.get("ResourceTags", [])}
    if pool and others:
        return f"decide: competes for {pool} with {', '.join(others)}"
    if pool is None:
        return "outside the pools" + (f"; overlaps {', '.join(others)}" if others else "")
    warnings = []
    if pool != "legacy":
        if network(vpc).prefixlen not in NETMASKS:
            warnings.append(f"netmask /{network(vpc).prefixlen}")
        if tags.get("environment") != pool:
            warnings.append(f"tag environment={tags.get('environment')}")
    return f"import into {pool}" + (f", noncompliant: {'; '.join(warnings)}" if warnings else "")


if __name__ == "__main__":
    resources = json.load(sys.stdin)["IpamResourceCidrs"]
    vpcs = [r for r in resources
            if r["ResourceType"] == "vpc" and ":" not in r["ResourceCidr"]]
    pending = [v for v in vpcs if v["ManagementState"] == "unmanaged"]
    for v in sorted(pending, key=network):
        print(f'{v["ResourceCidr"]:<16} {v.get("ResourceName", v["ResourceId"]):<14} {classify(v, vpcs)}')
```

```bash
aws ec2 get-ipam-resource-cidrs --profile network-read --region sa-east-1 \
  --ipam-scope-id ipam-scope-0eeeeffff00001111 \
  --output json | python3 classify.py
```

I ran the script against a synthetic JSON that mirrors the table. This was the output:

```text
10.1.0.0/16      billing-prod   import into prod
10.2.0.0/25      reports-prod   import into prod, noncompliant: netmask /25
10.2.64.0/20     catalog-prod   decide: competes for prod with vpc-catalog-copy
10.2.64.0/20     catalog-copy   decide: competes for prod with vpc-catalog-prod
10.3.0.0/20      tools-dev      import into prod, noncompliant: tag environment=nonprod
10.240.0.0/16    old-prod       import into legacy
10.241.0.0/16    old-dev        import into legacy
10.242.0.0/16    old-egress     import into legacy
172.20.0.0/16    partner        import into legacy
172.31.0.0/16    default-prod   outside the pools; overlaps vpc-default-dev
172.31.0.0/16    default-dev    outside the pools; overlaps vpc-default-prod
```

The classification is a prediction based on the documented rules. IPAM decides the final state, and comparing the two is how the process ends.

### What to do with the hard cases

**`reports-prod` and `tools-dev`** should be imported even though they are wrong. Noncompliant means occupied and visible, which beats free on paper. The issue stays recorded in IPAM itself until someone migrates the network or accepts the exception.

**`catalog-prod` and `catalog-copy`** can't coexist in a routed network. If `auto_import` is turned on as things stand, the choice will be random. To control the outcome, mark the copy as `ignored` before turning the import on, wait for `catalog-prod` to become `managed`, then unmark the copy. By the rules above it can't be imported, because the block already has an owner, and it will show up as overlapping again. That sequence is my own deduction from the documentation; test it with a disposable VPC before relying on it. The last step matters: leaving the copy ignored would hide the conflict.

**The default VPCs** stay out of the plan. In this example nobody uses them: they would be deleted once we confirm they have no network interfaces.

## A pool just for the legacy networks

The networks from `10.240.0.0/16` to `10.242.0.0/16` sit inside the `10.0.0.0/8` root, but the root has no locale and therefore imports nothing. Reserving the range manually would work. The VPCs would remain `unmanaged`, though, and could show up as overlapping their own reservation, since IPAM also [takes manual allocations into account](https://docs.aws.amazon.com/vpc/latest/ipam/monitor-cidr-compliance-ipam.html) in that check.

I preferred one `legacy` pool per Region, with import turned on and **no RAM share**. It takes in the old VPCs, and the workload accounts can't request blocks from it. How much is left in there is a simple measure of the work still pending.

This code extends the pool hierarchy module, in the network account:

```hcl
locals {
  # Blocks of old VPCs that sit outside the regional pools.
  legacy = {
    "sa-east-1" = ["10.240.0.0/14", "172.20.0.0/16"]
  }

  # Networks that are not AWS resources: nothing will import them.
  reservations = {
    "main-datacenter" = "10.200.0.0/16"
  }

  legacy_cidrs = merge([
    for region, cidrs in local.legacy : {
      for cidr in cidrs : "${region}/${cidr}" => { region = region, cidr = cidr }
    }
  ]...)

  # Only blocks outside 10.0.0.0/8 need to be added to the root.
  outside_root = toset([
    for l in values(local.legacy_cidrs) : l.cidr
    if cidrhost("${cidrhost(l.cidr, 0)}/${split("/", local.root)[1]}", 0) != cidrhost(local.root, 0)
  ])
}

resource "aws_vpc_ipam_pool_cidr" "root_legacy" {
  for_each = local.outside_root

  ipam_pool_id = aws_vpc_ipam_pool.root.id
  cidr         = each.value
}

# One pool per Region, not shared: it takes in the old VPCs
# and hands no block to a new VPC.
resource "aws_vpc_ipam_pool" "legacy" {
  for_each = local.legacy

  address_family      = "ipv4"
  ipam_scope_id       = aws_vpc_ipam.main.private_default_scope_id
  source_ipam_pool_id = aws_vpc_ipam_pool.root.id
  locale              = each.key
  description         = "legacy in ${each.key}"
  auto_import         = true
}

resource "aws_vpc_ipam_pool_cidr" "legacy" {
  for_each = local.legacy_cidrs

  ipam_pool_id = aws_vpc_ipam_pool.legacy[each.value.region].id
  cidr         = each.value.cidr

  depends_on = [aws_vpc_ipam_pool_cidr.root, aws_vpc_ipam_pool_cidr.root_legacy]
}

resource "aws_vpc_ipam_pool_cidr_allocation" "reservation" {
  for_each = local.reservations

  ipam_pool_id = aws_vpc_ipam_pool.root.id
  cidr         = each.value
  description  = each.key

  depends_on = [aws_vpc_ipam_pool_cidr.root]
}
```

The `10.240.0.0/14` block includes `10.243.0.0/16`, which no VPC uses. I accepted the leftover to keep a single block. If you need that space, list the three `/16` blocks instead.

In the environment pools, add two things to the `aws_vpc_ipam_pool.environment` resource:

```hcl
  auto_import = true
  allocation_resource_tags = {
    environment = each.value.environment
  }
```

The tag rule is what makes `tools-dev` visible as noncompliant in the `prod` pool. It also starts applying to new VPCs: anyone allocating from the pool without the right `environment` tag will have the creation refused. Tell the teams beforehand.

## The plan that recreates the VPC

After the import, the billing VPC is `managed`, with an allocation in the `prod` pool. Updating its code to reflect that seems natural:

```hcl
resource "aws_vpc" "billing" {
  cidr_block        = "10.1.0.0/16"
  ipv4_ipam_pool_id = "ipam-pool-0aaaabbbbccccdddd" # don't do this
}
```

I built a local state with this VPC and ran `plan` with AWS provider 6.75.0:

```text
  # aws_vpc.billing must be replaced
-/+ resource "aws_vpc" "billing" {
      + ipv4_ipam_pool_id = "ipam-pool-0aaaabbbbccccdddd" # forces replacement
...
Plan: 1 to add, 0 to change, 1 to destroy.
```

In the provider, `ipv4_ipam_pool_id` is a creation parameter, and changing it requires a new resource. Without that line, the same state yields `No changes`. The import happens on the IPAM side, so **the old VPC's code stays as it is**, with a literal `cidr_block`. A comment next to the CIDR saying the block is managed by the pool keeps someone from "fixing" the apparent inconsistency.

To grow this VPC later, the extra block can come from the pool without touching the main resource, using [`aws_vpc_ipv4_cidr_block_association`](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/vpc_ipv4_cidr_block_association):

```hcl
resource "aws_vpc_ipv4_cidr_block_association" "expansion" {
  vpc_id              = aws_vpc.billing.id
  ipv4_ipam_pool_id   = var.ipam_pool_id
  ipv4_netmask_length = 20
}
```

## Turning the import off didn't work through Terraform

I meant to recommend turning `auto_import` off at the end of the migration. When I tested going from `true` back to `false`, `apply` succeeded, but the next plan showed the same change:

```text
      ~ auto_import = true -> false
Plan: 0 to add, 1 to change, 0 to destroy.
```

The test used a local server in place of the EC2 API, which logged what provider 6.75.0 sent:

```text
{'Action': 'ModifyIpamPool', 'Description': 'prod', 'IpamPoolId': 'ipam-pool-0aaa'}
```

The `AutoImport` field isn't in the call. The [provider code](https://github.com/hashicorp/terraform-provider-aws/blob/v6.75.0/internal/service/ec2/vpc_ipam_pool.go) only includes it when the value is true. My server always answered `true`, so the test proves the omission in the call, not how AWS reacts to it. If you need to turn the import off with this version, use the CLI and check the result:

```bash
aws ec2 modify-ipam-pool --profile network-admin --region sa-east-1 \
  --ipam-pool-id ipam-pool-0aaaabbbbccccdddd --no-auto-import
```

The problem made me revisit the recommendation. Leaving the import on in the environment pools also records a VPC created by hand inside the range, for as long as the SCP isn't there. The price is that this VPC gets an allocation without having asked for one. For this example, I'd rather pay that price.

## The migration order

The dangerous period is the gap between opening the pool and finishing the import. If a team requests a block in between, it may receive the address of an old VPC, and the old one will no longer be importable.

1. **Pause allocations.** Suspend the pipelines that create VPCs from the pools, or temporarily withdraw the share. If the pools haven't been shared yet, even better: do everything first.
2. **Export and classify.** Resolve the `decide` cases before turning any import on.
3. **Create the legacy pool and the reservations.** The data center goes in here.
4. **Turn on `auto_import`** in the environment pools.
5. **Wait and compare.** Repeat the script until only the known exceptions remain.
6. **Reopen allocations.**
7. **Apply the SCP last.** The [policy documented by AWS](https://docs.aws.amazon.com/vpc/latest/ipam/scp-ipam.html) denies `CreateVpc` and `AssociateVpcCidrBlock` without an IPAM pool. Old VPCs aren't affected by merely existing, but growing one of them with a literal CIDR will stop working.

For step 5, two queries complement the script. The first shows what became an allocation. The second asks the pool what the next `/20` would be, without allocating it:

```bash
aws ec2 get-ipam-pool-allocations --profile network-read --region sa-east-1 \
  --ipam-pool-id ipam-pool-0aaaabbbbccccdddd \
  --query 'IpamPoolAllocations[].{cidr:Cidr,type:ResourceType,resource:ResourceId}'

aws ec2 allocate-ipam-pool-cidr --profile network-admin --region sa-east-1 \
  --ipam-pool-id ipam-pool-0aaaabbbbccccdddd \
  --netmask-length 20 --preview-next-cidr
```

The second uses the same IAM action that really allocates. Forgetting `--preview-next-cidr` creates a manual allocation, so it doesn't belong in a read-only profile.

## What was tested

- **Terraform:** the full module, with the hierarchy from the earlier post plus the legacy pool, passed `fmt`, `validate` and a `terraform test` with a mocked provider, on version 1.17.3 with AWS provider 6.75.0.
- **VPC replacement:** `plan` with a local state, with and without the pool ID.
- **`auto_import`:** `apply` against a local server that imitates two EC2 actions.
- **Classification:** the script ran on the synthetic data from the table.

Nothing was applied to an AWS account. The import behavior, the states and the SCP come from the documentation. I didn't measure how long the import takes.

## What I'd take to the next project

- **Import before sharing.** The migration is simpler while nobody can request blocks yet.
- **Prefer a noncompliant network to an unknown one.** The first one occupies its own space.
- **Don't use `ignored` to clean up the dashboard.** It returns the block to the pool and removes the overlap alert.
- **Leave the old VPC's code alone.** Adding the pool plans the destruction of the network.
- **Be suspicious of an `apply` that ends well.** Run a second `plan`; that is what exposed the `auto_import` problem.
- **Save the SCP for last.** Before that, it blocks people who have no alternative yet.

With the space recorded, what's left is deciding who talks to whom. The next post in the series covers segmentation on Transit Gateway: separate tables per environment, and exceptions that don't open the whole network.
