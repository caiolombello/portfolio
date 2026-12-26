---
title: 'I shared the resource through RAM. How does the other account find it?'
description: >-
  AWS RAM grants access to the resource, but it doesn't hand the ID to whoever
  will use it. See how to use the share name as a contract and look up the IPAM
  pool and Transit Gateway in Terraform without copying IDs.
author: Caio Barbieri
category: AWS networking and governance
tags:
  - AWS
  - AWS RAM
  - IPAM
  - Transit Gateway
  - Terraform
  - Multi-account
date: '2026-12-28'
published: true
coverImage: /images/posts/aws-ram-descoberta/capa.webp
---
The network account shared the Transit Gateway and the IPAM pool. The `apply` finished with no errors, and the RAM console shows everything associated. In the production account, the `payments-prod` VPC module is still stuck on two required variables: `ipam_pool_id` and `transit_gateway_id`. Someone opens the other account's console, copies both IDs, and pastes them into `tfvars`.

It works. By the tenth account, that's twenty hand-pasted IDs, and none of them says where it came from.

The last two posts in the series left this question open. In the [post about IPAM](/blog/ipam-multi-account-hierarquia-de-pools.en), the pool ID came in through a variable. In the [post about the spoke contract](/blog/spoke-transit-gateway-contrato-entre-contas.en), so did the TGW ID. This post replaces both variables with a lookup.

The example is synthetic: accounts, IDs, and addresses are fictitious.

## What RAM delivers, and what it doesn't

AWS RAM solves permission. Once the share is in place, the consumer account can [see the resource in the originating service's console and APIs](https://docs.aws.amazon.com/ram/latest/userguide/what-is.html). What it doesn't do is tell your code which of the visible resources is the right one.

Before you look anything up, the share has to have arrived. Inside the organization, that depends on one setting:

| Situation | What happens in the consumer account |
| --- | --- |
| Same organization, with RAM sharing enabled | [Automatic access, no invitation](https://docs.aws.amazon.com/ram/latest/userguide/working-with-shared-invitations.html) |
| Same organization, without that setting | The account is [treated as a standalone account](https://docs.aws.amazon.com/ram/latest/userguide/tshoot-shared-org-no-invite.html): it gets an invitation and has to accept it |
| Share with no principal | Nothing. No account was named |

The first row explains a common question: the invitation that never arrives. With the setting on, it isn't supposed to, and the `aws_ram_resource_share_accepter` resource [isn't needed](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/ram_resource_share_accepter). The setting has to be turned on [through RAM itself](https://docs.aws.amazon.com/ram/latest/userguide/getting-started-sharing.html), in the management account. Enabling trusted access only through AWS Organizations doesn't create the role RAM needs.

## What the lookup has to guarantee

1. **No copied IDs.** The consumer account knows one name and the network account ID, nothing else.
2. **A single result or an error.** Finding two pools and silently picking one is worse than finding none.
3. **Owner checked.** The resource has to come from the network account, not from any account that shares something similar.
4. **No access to the other account's state.** Same rule as the previous post.
5. **Visible change.** If the resource behind the name changes, that has to show up before `apply`.

## Four ways to find the resource

**A. ID through a variable.** This is the simplest and most stable option: the value only changes when someone edits the file. With one or two accounts, I'd stay with it. The problem is scale, and a pasted ID doesn't prove it points to the right environment.

**B. Filter on the service API.** The `aws_vpc_ipam_pool` and `aws_ec2_transit_gateway` data sources accept filters, and the instinct is to filter by tag. But EC2 tags are [available only in the account that created them](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/Using_Tags.html); the documented exception is images. The `environment = "prod"` tag the network account put on the pool is no use as a filter in the production account. In a project I followed, the consumer code used the pool data source with a fixed ID, and a comment next to it said filters didn't work well with shared pools. I haven't reproduced that behavior. Filtering by `description` would be an alternative, but I found no guarantee in the documentation that another account can see that field.

**C. Share name in RAM.** The consumer account asks RAM what it received from other accounts, filters by name, and reads the ARNs inside. The name, the owner, and the resource list are all part of the API response.

**D. SSM Parameter Store parameter.** The network account writes the IDs to a parameter and shares the parameter, also through RAM. That requires the [advanced tier, and reads need the full ARN](https://docs.aws.amazon.com/systems-manager/latest/userguide/parameter-store-shared-parameters.html). Each advanced parameter costs [US$0.05 per month, plus API calls](https://aws.amazon.com/systems-manager/pricing/).

| | A. Variable | B. Filter | C. Name in RAM | D. SSM |
| --- | --- | --- | --- | --- |
| Avoids copying IDs | No | Yes | Yes | Yes |
| Checks the owner | No | Through the ARN | Yes | Through the ARN |
| Carries data beyond the ID | No | No | No | Yes |
| Extra resource to maintain | None | None | None | Parameter |

I went with C. The share already exists, because without it there would be no access, and its name becomes the contract. I'd move to D when the consumer account needed something that isn't a shared resource, such as the environment CIDR or a list of DNS resolvers.

## Part 1: one share per environment

The choice has a consequence on the network side. In the IPAM post, a single share, `ipam-environment-pools`, carried all six environment pools to a single OU. It doesn't work for this lookup: the answer would be a list of six ARNs, and [a pool's ARN](https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazonec2.html#amazonec2-resources-for-iam-policies) carries neither environment nor Region.

The split is now per environment. Each share carries one pool and the TGW to that environment's OU:

```hcl
terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = "sa-east-1" # TGW Region and IPAM home Region
}

variable "segments" {
  type = map(object({
    ou_arn              = string
    ipam_pool_arn       = string
    transit_gateway_arn = string
  }))
  description = "One item per environment: who receives and what they receive"

  validation {
    condition = alltrue([
      for s in values(var.segments) :
      can(regex("^arn:aws:organizations::[0-9]{12}:ou/", s.ou_arn))
    ])
    error_message = "Each segment needs an OU ARN. Without a principal, nobody receives the share."
  }
}

locals {
  resources = merge([
    for name, s in var.segments : {
      "${name}/ipam-pool"       = { segment = name, arn = s.ipam_pool_arn }
      "${name}/transit-gateway" = { segment = name, arn = s.transit_gateway_arn }
    }
  ]...)
}

# The name is the interface: the consumer account looks it up.
resource "aws_ram_resource_share" "segment" {
  for_each = var.segments

  name                      = "network-sa-east-1-${each.key}"
  allow_external_principals = false
}

resource "aws_ram_resource_association" "segment" {
  for_each = local.resources

  resource_share_arn = aws_ram_resource_share.segment[each.value.segment].arn
  resource_arn       = each.value.arn
}

# The OU comes last, once the share is complete.
resource "aws_ram_principal_association" "segment" {
  for_each = var.segments

  resource_share_arn = aws_ram_resource_share.segment[each.key].arn
  principal          = each.value.ou_arn

  depends_on = [aws_ram_resource_association.segment]
}
```

The TGW appears in both shares, and that's allowed: RAM [combines the permissions of the shares](https://docs.aws.amazon.com/ram/latest/userguide/getting-started-terms-and-concepts.html) that include the resource. The split also fixes a simplification from that post. Now the production OU receives only the production pool.

The `depends_on` on the OU association closes a bad window. Without it, the consumer account could see the share with the TGW inside and the pool still on its way.

If you already have the old share, you can create the new ones next to it, migrate the accounts, and only then remove it. Until it's removed, the old OU keeps access to all six pools.

## Part 2: the lookup in the consumer account

The `discovery.tf` file goes into the spoke module:

```hcl
variable "network_account_id" {
  type        = string
  description = "ID of the network account, owner of the TGW and the IPAM"

  validation {
    condition     = can(regex("^[0-9]{12}$", var.network_account_id))
    error_message = "Provide the 12-digit network account ID."
  }
}

data "aws_ram_resource_share" "network" {
  name                  = "network-sa-east-1-prod"
  resource_owner        = "OTHER-ACCOUNTS"
  resource_share_status = "ACTIVE"

  lifecycle {
    postcondition {
      condition     = self.owning_account_id == var.network_account_id
      error_message = "The share exists, but it does not belong to the network account."
    }

    postcondition {
      condition     = length([for a in self.resource_arns : a if strcontains(a, ":ipam-pool/")]) == 1
      error_message = "The contract requires exactly one IPAM pool in this share."
    }

    postcondition {
      condition     = length([for a in self.resource_arns : a if strcontains(a, ":transit-gateway/")]) == 1
      error_message = "The contract requires exactly one Transit Gateway in this share."
    }
  }
}

locals {
  # arn:aws:ec2::<account>:ipam-pool/<id> and arn:aws:ec2:<region>:<account>:transit-gateway/<id>
  ipam_pool_id = one([
    for a in data.aws_ram_resource_share.network.resource_arns :
    split("/", a)[1] if strcontains(a, ":ipam-pool/")
  ])

  transit_gateway_id = one([
    for a in data.aws_ram_resource_share.network.resource_arns :
    split("/", a)[1] if strcontains(a, ":transit-gateway/")
  ])
}
```

In the previous post's module, the `ipam_pool_id` and `transit_gateway_id` variables go away, and `var.` becomes `local.` where they were used:

```hcl
resource "aws_vpc" "this" {
  ipv4_ipam_pool_id   = local.ipam_pool_id
  ipv4_netmask_length = 20

  tags = {
    Name        = "payments-prod"
    environment = "prod"
  }

  lifecycle {
    prevent_destroy = true
  }
}
```

The `prevent_destroy` is new, and the next section explains why. The other details of the lookup:

- **`OTHER-ACCOUNTS` is what changes the point of view.** With `SELF`, RAM lists what the account itself shares. That's the value in the provider examples, and in the consumer account it finds nothing.
- **`ACTIVE` ignores what was deleted.** A deleted share [stays visible for two hours](https://docs.aws.amazon.com/ram/latest/userguide/working-with-sharing-delete.html). Without the filter, recreating a share under the same name can make the lookup find two.
- **The owner is checked after the lookup.** I found no guarantee in the RAM documentation that names are unique. Another account in the organization can create a share with the same name and include you as a principal. The name locates; the account ID confirms.
- **The pipeline role needs to read RAM.** The data source calls `ram:GetResourceShares` and `ram:ListResources`. Access to the pool or the TGW doesn't include those actions.

The network account ID is still typed in. The difference is that it's a single value, the same for every account and resource, and it doesn't change when a pool is recreated.

## Where this lookup fails

**The ID changed, and the plan wants to recreate the VPC.** This is the price of trading a fixed value for a lookup. In the provider, `ipv4_ipam_pool_id` [forces replacement](https://github.com/hashicorp/terraform-provider-aws/blob/main/internal/service/ec2/vpc_.go) of the VPC, and `transit_gateway_id` does [the same to the attachment](https://github.com/hashicorp/terraform-provider-aws/blob/main/internal/service/ec2/transitgateway_vpc_attachment.go). If the network account swaps the pool inside the share, the next plan in every spoke shows this:

```text
~ ipv4_ipam_pool_id = "ipam-pool-0aaa" -> "ipam-pool-0bbb" # forces replacement
```

With `prevent_destroy`, the plan stops with `Instance cannot be destroyed`. I'd use the same protection on the attachment. For the network account, the rule is to treat the share's contents as immutable: a new pool ships under a new name, such as `network-sa-east-1-prod-v2`, and existing VPCs keep pointing to the old one.

**The wrong Region returns nothing.** A RAM share [is Regional](https://docs.aws.amazon.com/ram/latest/userguide/working-with-regional-vs-global.html), and the lookup only sees the provider's Region. The IPAM pool has one more trap: it can only be shared [in the IPAM's home Region](https://docs.aws.amazon.com/vpc/latest/ipam/share-pool-ipam.html). A VPC in `us-east-1` depends on a TGW shared in `us-east-1` and on a pool, `us-east-1/prod`, shared in `sa-east-1`.

The code in Part 2 doesn't handle this case, because it requires both resources in the same share. It takes two lookups, for example `network-us-east-1-prod` for the TGW and `ipam-us-east-1-prod` for the pool. The name states the Region where the VPC will be created. The Region of the lookup is a separate matter: the pool one needs `region = "sa-east-1"` on the data source, an argument available in version 6 of the provider. Both check the owner, and each keeps only the postcondition for the resource it brings. I haven't simulated this variation.

**The error doesn't tell you the cause.** When nothing is found, the message is the same for a wrong Region, a missing principal, and a mistyped name. This table helps tell them apart:

| What you see | What to check |
| --- | --- |
| `no matching RAM Resource Share found` | Region, name, associated OU, and whether sharing with Organizations is enabled |
| `multiple RAM Resource Shares matched` | Missing `ACTIVE` filter, or another account using the same name |
| `AccessDeniedException` on `ram:GetResourceShares` | The pipeline role's permissions |
| Pool or TGW postcondition error | The share's contents. Associations can [take a few minutes](https://docs.aws.amazon.com/ram/latest/userguide/getting-started-sharing.html) |

**The lookup doesn't check what's in the pool.** If the network account puts the nonprod pool in the production share, every condition passes. The name is a promise made by whoever publishes it. What catches this mistake is the CIDR precondition from the previous post, which rejects a VPC outside the segment's block. But it runs in the network account, when the VPC already exists with the wrong CIDR. That's why it's worth checking the pool's block before the first `apply`, as I show in the next section.

## How I validated it, and what you should validate

**What was run.** Both modules went through `terraform fmt` and `terraform validate`, on Terraform 1.17.3 and AWS provider 6.75.0. On the network side, a `terraform test` with mocks confirmed the counts and the rejection of an empty OU. On the spoke side, I pointed the RAM endpoint at a local server that simulates the API responses and ran `terraform plan` in eleven scenarios:

| Simulated scenario | Plan result |
| --- | --- |
| One correct share | Finds both IDs |
| No share | Fails: `no matching` |
| Two with the same name | Fails: `multiple` |
| One deleted and one active, with the `ACTIVE` filter | Finds both IDs |
| One deleted and one active, without the filter | Fails: `multiple` |
| Share from another account | Fails on the owner postcondition |
| No pool, or two pools | Fails on the pool postcondition in both cases |
| No Transit Gateway | Fails on the TGW postcondition |
| Role without RAM permission | Fails: `AccessDeniedException` |
| Pool swapped, with the VPC already in state | Fails on `prevent_destroy` |

This proves how the code reacts to each response, not that AWS responds that way. Nothing was applied in a real account for this article.

**What to confirm in your account.** Before touching Terraform, run this in the consumer account, with the same role the pipeline uses:

```bash
aws ram get-resource-shares \
  --region sa-east-1 \
  --resource-owner OTHER-ACCOUNTS \
  --resource-share-status ACTIVE \
  --name network-sa-east-1-prod \
  --query 'resourceShares[].{name:name,owner:owningAccountId,arn:resourceShareArn}'

aws ram list-resources \
  --region sa-east-1 \
  --resource-owner OTHER-ACCOUNTS \
  --resource-share-arns <share-arn> \
  --query 'resources[].{type:type,arn:arn,status:status}'
```

The first command should return one item, with the network account as the owner. The second, one `ec2:IpamPool` and one `ec2:TransitGateway`. With the pool ID in hand, check that it really is the production one:

```bash
aws ec2 get-ipam-pool-cidrs \
  --region sa-east-1 \
  --ipam-pool-id <pool-id>
```

The expected block is `10.0.0.0/14`. RAM's default permission for pools [allows viewing the CIDRs](https://docs.aws.amazon.com/vpc/latest/ipam/share-pool-ipam.html). All of these commands are read-only.

A negative test is worth it too: run the lookup for `network-sa-east-1-prod` in a nonprod account. The result should be empty. If something comes back, the associated OU is broader than you think.

## What I'd take to the next project

- **Give the share a name that works as a contract.** Region and environment in the name, one resource of each type inside.
- **Check the owner, not just the name.** The name locates, the account ID confirms.
- **Prefer failing to choosing.** Zero or two results should stop the plan.
- **Protect what depends on the ID.** A lookup whose result changes can ask to recreate the VPC.
- **Publish a new name when the resource changes.** Swapping the contents hits every consumer at once.
- **With one or two accounts, use the variable.** The lookup pays off as the number of accounts grows.

Two topics promised in earlier posts are still missing: how to bring existing networks into IPAM, and how to design segmentation with association and propagation when environments need different exceptions.
