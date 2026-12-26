---
title: "Transit Gateway: exceptions between environments that don't open the whole network"
description: >-
  Two exceptions in the environment table open four paths. How to give a
  dedicated table to the spokes that must cross the boundary, and check the
  reach in the plan, before the apply.
author: Caio Barbieri
category: AWS networking and governance
tags:
  - AWS
  - Transit Gateway
  - Segmentation
  - Terraform
  - Networking
date: '2027-01-11'
published: true
coverImage: /images/posts/tgw-excecoes/capa.webp
---
The request looks small: the deploy runners, which live in `nonprod`, need to reach the payments instances in `prod`. On the Transit Gateway, the two environments have separate tables that block every private destination. Two routes solve it, one in each table.

The following week brings another request just like it. Reports, in `nonprod`, needs to query billing, in `prod`. Two more routes. By now, reports can also reach payments, the runners can reach billing, and nobody asked for either.

This post shows why that happens, which design I used in the example, and how to list who can talk to whom from the Terraform plan.

The example is synthetic: accounts, IDs and addresses are fictional. It continues the hub built in [the contract between the VPC account and the network account](/blog/spoke-transit-gateway-contrato-entre-contas.en).

## Association and propagation are different things

Both operations connect an attachment to a table, and mixing them up is behind many segmentation mistakes.

- **Association** defines which table the Transit Gateway looks up for traffic **leaving** that attachment. Each attachment [has at most one](https://docs.aws.amazon.com/vpc/latest/tgw/how-transit-gateways-work.html).
- **Propagation** installs that attachment's routes in a table, so that the attachments associated with it can **reach** it. It can be done in several tables, and there is no filter: for a VPC, every CIDR block goes in.

The table therefore answers "where can the attachments associated with me go?". It can't tell one associated attachment from another. Whatever you put in it applies to all of them.

The hub in this series has three tables:

| Table | Who is associated | Routes |
| --- | --- | --- |
| `rt-prod` | Production spokes | `0.0.0.0/0` to egress; blackhole for the three private ranges |
| `rt-nonprod` | Nonproduction spokes | The same |
| `rt-return` | Egress VPC | Propagated by every spoke |

The blackholes cover `10.0.0.0/8`, `172.16.0.0/12` and `192.168.0.0/16`. They also block traffic between spokes in the same environment and close the [NAT detour](/blog/hub-and-spoke-aws-caminho-do-trafego.en), in which private traffic followed the default route and came back through egress.

A `/20` route cuts through that block because the most specific route wins. That is what makes an exception possible, and far too easy.

## The exception in the environment table

The spokes in this post:

| Spoke | CIDR | Environment |
| --- | --- | --- |
| `payments-prod` | `10.0.16.0/20` | prod |
| `billing-prod` | `10.1.0.0/16` | prod |
| `runners-nonprod` | `10.4.16.0/20` | nonprod |
| `reports-nonprod` | `10.4.32.0/20` | nonprod |
| `site-nonprod` | `10.4.48.0/20` | nonprod |

The direct answer to the first request is to propagate payments into `rt-nonprod` and the runners into `rt-prod`, or to create the equivalent static routes. This was the calculated result:

```text
both ways  payments-prod <-> runners-nonprod
one way    billing-prod -> runners-nonprod
one way    reports-nonprod -> payments-prod
one way    site-nonprod -> payments-prod
```

The both-ways line is what was requested. The other three are one-way paths: the packet arrives, but the reply hits the blackhole in the other table. A TCP connection can't complete like that, and a `curl` test would tell you everything is isolated. The packet was still delivered. For a service that acts on receiving a UDP datagram, that is enough.

With the second request, the halves meet:

```text
both ways  billing-prod <-> reports-nonprod
both ways  billing-prod <-> runners-nonprod
both ways  payments-prod <-> reports-nonprod
both ways  payments-prod <-> runners-nonprod
one way    site-nonprod -> billing-prod
one way    site-nonprod -> payments-prod
```

Two pairs were approved and four were opened. It is multiplication: with three spokes on each side, three independent exceptions become nine pairs. Each individual review looks correct, because the diff only shows the two new routes.

## Four ways to meet the request

| Option | What it opens | Cost |
| --- | --- | --- |
| Routes in the environment tables | The product of all exceptions | No new resources; the reach grows without showing in the diff |
| Dedicated table for spokes with an exception | Only the declared pairs | One table per spoke involved, plus an association change |
| Dedicated table for every spoke | Only the declared pairs | More tables from day one, no association change later |
| PrivateLink | One service, with no route between the networks | Endpoint, load balancer and the charges for both |

If the request is "I need to call API X", I start with [PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html). The consumer creates an endpoint in its own VPC and no route crosses the boundary. The runners are a different case: they need to reach several instances, which change over time. A route makes sense there.

I chose the second option. An ordinary spoke stays in the environment table, which never receives an exception. A spoke that takes part in one leaves that table and gets its own, with the same blocks and the routes for the declared pairs.

The practical limit is the count. The [default quota](https://docs.aws.amazon.com/vpc/latest/tgw/transit-gateway-quotas.html) is 20 tables per Transit Gateway, adjustable. With three already used by the hub, there is room for eight pairs with no spokes in common. If I got near that, I'd read it as a missing segment rather than a missing quota.

## Exceptions become data

Each exception has its two sides, a reason and an expiry date. This code lives in the network account. The `transit_gateway_id` and `tgw_route_table_ids` variables already exist in the earlier post's module:

```hcl
variable "egress_attachment_id" {
  type = string
}

variable "exceptions" {
  description = "Pairs of spokes allowed to talk, with a reason and an expiry date."
  type = map(object({
    between  = set(string)
    reason = string
    expires = string
  }))
  default = {}

  validation {
    condition = alltrue([
      for e in values(var.exceptions) :
      length(e.between) == 2 && can(timeadd(e.expires, "0s"))
    ])
    error_message = "Each exception links exactly two spokes and expires on an RFC 3339 date."
  }
}
```

The two requests from the example look like this:

```hcl
exceptions = {
  "deploy-payments" = {
    between  = ["runners-nonprod", "payments-prod"]
    reason = "Deploys to the payments instances until the pipeline is replaced"
    expires = "2027-03-31T00:00:00Z"
  }
  "billing-report" = {
    between  = ["reports-nonprod", "billing-prod"]
    reason = "Validating the new report with masked data"
    expires = "2027-02-28T00:00:00Z"
  }
}
```

The `locals` turn each pair into two routes. The spoke list is the one from the earlier post, repeated here with the five from this example:

```hcl
locals {
  private_space = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"]

  spokes = {
    "payments-prod"    = { attachment_id = "tgw-attach-0aaaa1111bbbb2222", vpc_cidr = "10.0.16.0/20", segment = "prod" }
    "billing-prod"   = { attachment_id = "tgw-attach-0bbbb1111cccc2222", vpc_cidr = "10.1.0.0/16", segment = "prod" }
    "runners-nonprod"    = { attachment_id = "tgw-attach-0cccc1111dddd2222", vpc_cidr = "10.4.16.0/20", segment = "nonprod" }
    "reports-nonprod" = { attachment_id = "tgw-attach-0dddd1111eeee2222", vpc_cidr = "10.4.32.0/20", segment = "nonprod" }
    "site-nonprod"       = { attachment_id = "tgw-attach-0eeee1111ffff2222", vpc_cidr = "10.4.48.0/20", segment = "nonprod" }
  }

  # A spoke with an exception leaves the segment table and gets its own.
  with_exception = toset(flatten([for e in values(var.exceptions) : tolist(e.between)]))

  # Each exception becomes two routes: one way in each spoke's table.
  exception_routes = merge([
    for e in values(var.exceptions) : {
      for source in e.between : "${source}/${one(setsubtract(e.between, [source]))}" => {
        source      = source
        destination = one(setsubtract(e.between, [source]))
      }
    }
  ]...)

  exception_blocks = {
    for pair in setproduct(local.with_exception, local.private_space) :
    "${pair[0]}/${pair[1]}" => { spoke = pair[0], cidr = pair[1] }
  }
}
```

And the resources:

```hcl
resource "aws_ec2_transit_gateway_route_table" "exception" {
  for_each = local.with_exception

  transit_gateway_id = var.transit_gateway_id
  tags               = { Name = "rt-exception-${each.key}" }
}

resource "aws_ec2_transit_gateway_route" "exception_egress" {
  for_each = local.with_exception

  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.exception[each.key].id
  destination_cidr_block         = "0.0.0.0/0"
  transit_gateway_attachment_id  = var.egress_attachment_id
}

resource "aws_ec2_transit_gateway_route" "exception_blackhole" {
  for_each = local.exception_blocks

  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.exception[each.value.spoke].id
  destination_cidr_block         = each.value.cidr
  blackhole                      = true
}

resource "aws_ec2_transit_gateway_route" "exception" {
  for_each = local.exception_routes

  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.exception[each.value.source].id
  destination_cidr_block         = local.spokes[each.value.destination].vpc_cidr
  transit_gateway_attachment_id  = local.spokes[each.value.destination].attachment_id
}

# Replaces the association from the earlier module.
resource "aws_ec2_transit_gateway_route_table_association" "spoke" {
  for_each = local.spokes

  transit_gateway_attachment_id = each.value.attachment_id
  transit_gateway_route_table_id = (
    contains(local.with_exception, each.key)
    ? aws_ec2_transit_gateway_route_table.exception[each.key].id
    : var.tgw_route_table_ids[each.value.segment]
  )

  # The new table must be complete before it takes the spoke.
  depends_on = [
    aws_ec2_transit_gateway_route.exception_egress,
    aws_ec2_transit_gateway_route.exception_blackhole,
    aws_ec2_transit_gateway_route.exception,
  ]
}

check "exception_expiry" {
  assert {
    condition = alltrue([
      for e in values(var.exceptions) : timecmp(plantimestamp(), e.expires) < 0
    ])
    error_message = "An exception has expired. Remove the entry or renew it with a new approval."
  }
}
```

Three choices here deserve an explanation.

**A static route instead of propagation.** Propagation brings every block of the VPC, including a secondary one somebody associates six months from now. With a static route, the allowed address is in the code. The price is that, if the VPC grows, the exception doesn't follow on its own. For an exception, I prefer it that way.

**Propagation into `rt-return` doesn't change.** It serves the return path for internet traffic and still applies to the spoke that changed tables. The attachment acceptance also stays as it was.

**The expiry date warns but doesn't block.** A `check` block produces a warning in the plan and lets the `apply` go on. If an expired exception broke the plan, an urgent fix on another spoke would be stuck because of it. The warning only works if somebody reads it, so it's worth having a scheduled job that runs the plan and turns that warning into a task for the exception's owner.

## The reach shows up in the plan

Reading the route diff doesn't show the reach. For that, the module publishes a summary with names instead of IDs:

```hcl
output "mesh" {
  value = {
    spokes = {
      for name, s in local.spokes : name => {
        cidr   = s.vpc_cidr
        table = contains(local.with_exception, name) ? "exception-${name}" : s.segment
      }
    }
    tables = merge(
      { for t in ["prod", "nonprod"] : t => concat(
        [{ cidr = "0.0.0.0/0", target = "egress" }],
        [for c in local.private_space : { cidr = c, target = "blackhole" }],
      ) },
      { for name in local.with_exception : "exception-${name}" => concat(
        [{ cidr = "0.0.0.0/0", target = "egress" }],
        [for c in local.private_space : { cidr = c, target = "blackhole" }],
        [for r in values(local.exception_routes) : { cidr = local.spokes[r.destination].vpc_cidr, target = r.destination } if r.source == name],
      ) },
    )
  }
}
```

No value depends on an ID that will only exist after the `apply`, so the summary is already complete in the plan. The script works out the most specific route in both directions, for each pair:

```python
import json
import sys
from ipaddress import ip_network
from itertools import combinations


def target(table, destination):
    """The most specific route containing the destination wins."""
    routes = [r for r in table if destination.subnet_of(ip_network(r["cidr"]))]
    if not routes:
        return "no route"
    return max(routes, key=lambda r: ip_network(r["cidr"]).prefixlen)["target"]


def reach(mesh):
    spokes, tables = mesh["spokes"], mesh["tables"]

    def sends(source, destination):
        return target(tables[spokes[source]["table"]], ip_network(spokes[destination]["cidr"]))

    for a, b in combinations(sorted(spokes), 2):
        forward, back = sends(a, b), sends(b, a)
        if forward == b and back == a:
            yield f"both ways  {a} <-> {b}"
        elif forward == b:
            yield f"one way    {a} -> {b}"
        elif back == a:
            yield f"one way    {b} -> {a}"
        for source, destination, result in ((a, b, forward), (b, a, back)):
            if result == "egress":
                yield f"NAT detour {source} -> {destination}"


if __name__ == "__main__":
    plan = json.load(sys.stdin)
    mesh = plan["planned_values"]["outputs"]["mesh"]["value"]
    print("\n".join(sorted(reach(mesh))) or "no pair of spokes can talk")
```

```bash
terraform plan -out tfplan
terraform show -json tfplan | python3 reach.py
```

With the two exceptions declared, the output was:

```text
both ways  billing-prod <-> reports-nonprod
both ways  payments-prod <-> runners-nonprod
```

Two requests, two pairs, no one-way path. Posting that list on the pull request gives the reviewer something they can approve without computing routes in their head.

The script has limits. It reads what the code declares, not what exists in the account: a route created in the console goes unnoticed, and the `prod` and `nonprod` tables enter the summary by design, without a lookup. It also doesn't handle a more specific route that covers only part of the destination VPC. To check the real state, query each table after the `apply`:

```bash
aws ec2 search-transit-gateway-routes --profile network-read --region sa-east-1 \
  --transit-gateway-route-table-id tgw-rtb-0aaaa1111bbbb2222 \
  --filters Name=type,Values=static,propagated \
  --query 'Routes[].{cidr:DestinationCidrBlock,state:State,type:Type}'
```

## Changing tables interrupts the spoke

I built a local state with the five spokes in the environment tables and added the first exception. The plan with AWS provider 6.75.0:

```text
  # aws_ec2_transit_gateway_route_table_association.spoke["payments-prod"] must be replaced
      ~ transit_gateway_route_table_id = "tgw-rtb-0aaaa1111bbbb2222" -> (known after apply) # forces replacement
  # aws_ec2_transit_gateway_route_table_association.spoke["runners-nonprod"] must be replaced
...
Plan: 14 to add, 0 to change, 2 to destroy.
```

Since an attachment only accepts one association, `create_before_destroy` doesn't help. Terraform undoes the old one and creates the new one. In between, the Transit Gateway has no table to decide where traffic leaving that spoke should go, and that includes internet traffic. The `depends_on` makes sure the new table is already complete, but it doesn't remove the gap. I didn't measure how long it lasts.

Payments is production. So the exception goes into a change window, with an outbound test ready for both spokes. Removing the exception goes through the same swap in the other direction. If that happens often in your environment, giving each spoke its own table from the start is cheaper.

## The route only opens the path

With the route in place, every port on the runners can see every port on payments, as far as the next layer allows. The network exception is only complete with a rule in the destination security group, restricted to the deploy port and the `10.4.16.0/20` block.

Transit Gateway also supports [security group referencing](https://docs.aws.amazon.com/vpc/latest/tgw/tgw-vpc-attachments.html) across VPCs, as long as the option is enabled on the gateway and on both attachments. It works for inbound rules only. It beats the CIDR when the source VPC hosts other things besides the runners.

## When the exception has become a segment

If five spokes ask for the same destination, such as an artifact repository or a log server, what you have there is a shared service. It deserves its own segment, with a table every spoke propagates into and a route to it in `rt-prod` and `rt-nonprod`.

That segment doesn't make the environments talk to each other, because Transit Gateway doesn't chain routes. But a compromised machine in there reaches both sides. I only put in it what I'd be willing to defend as production.

## What was tested

- **Terraform:** `fmt`, `validate` and `plan` on version 1.17.3, with AWS provider 6.75.0, with no exceptions, with one and with two. Also an expired exception, which produced the warning, and one with a single spoke, which was rejected.
- **Reach:** the script ran on the plan with the two exceptions. The outputs for the shared table design come from the same calculation, with the routes moved into the environment tables. Without the blackholes, it flagged the NAT detour.
- **Association change:** `plan` with a local state built for the test.

Nothing was applied to an AWS account and no packet was sent. The most-specific-route and single-association rules come from the documentation.

## What I'd take to the next project

- **Never put an exception in the environment table.** It applies to everyone associated and multiplies with the next one.
- **Test the one-way path as well as the connection.** A failing `curl` doesn't prove the packet stopped arriving.
- **Ask for a reason and an expiry date in the code itself.** Without a date, the exception becomes part of the design.
- **Review the reach instead of the routes.** The list of pairs fits in a pull request comment.
- **Treat the association change as a production change.** The whole spoke stops, along with the new path.
- **Count the exceptions.** Many for the same destination call for a segment.

Much of this series was checked without an AWS account, using plans, hand-built states and mocked providers. What that kind of test proves, and what it lets through, is a subject for an upcoming post.
