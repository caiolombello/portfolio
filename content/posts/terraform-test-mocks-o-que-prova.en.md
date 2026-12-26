---
title: 'terraform test with mocks: what a green test proves'
description: >-
  Three tests passed and the default route went nowhere. What mock_provider
  checks, what it hides, and which layer of testing catches each kind of
  mistake.
author: Caio Barbieri
category: AWS networking and governance
tags:
  - Terraform
  - Testing
  - AWS
  - Transit Gateway
  - IaC
date: '2027-01-25'
published: true
coverImage: /images/posts/terraform-test-mocks/capa.webp
---
Three tests, three `pass`. The module creates a Transit Gateway's route tables, associates each spoke with its environment's table, and sends the remaining traffic to the egress VPC. It ran in seconds, with no AWS credentials.

Except the default route had no target. Outbound traffic from every spoke would go nowhere, and the test had no way to say so.

I used this kind of test in the earlier posts of this series and I still use it. This one separates what it proves from what it only seems to prove, with a small module and the mistakes I managed to get past it.

The example is synthetic: IDs and addresses are fictional.

## What the mock actually does

`terraform test` runs `run` blocks, each with a `plan` or an `apply`, and checks conditions on the result. The default is `apply`. Since version 1.7, `mock_provider` swaps the provider for an imitation that [calls no API at all](https://developer.hashicorp.com/terraform/language/tests/mocking).

It knows the provider's schema: which attributes exist, their types, and which ones AWS computes. For those, it makes values up:

- text becomes a random eight-character string;
- a number becomes `0` and a boolean becomes `false`;
- lists, maps, and sets come back **empty**.

That last item caused the route problem.

## The module and the test that passed

The relevant part looks up the egress attachment by tag and creates a default route in each table:

```hcl
data "aws_ec2_transit_gateway_vpc_attachments" "egress" {
  filter {
    name   = "tag:role"
    values = ["egress"]
  }
}

resource "aws_ec2_transit_gateway_route_table" "environment" {
  for_each = local.environments

  transit_gateway_id = var.transit_gateway_id
  tags               = { Name = "rt-${each.key}" }
}

resource "aws_ec2_transit_gateway_route_table_association" "spoke" {
  for_each = var.spokes

  transit_gateway_attachment_id  = each.value.attachment_id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.environment[each.value.environment].id
}

resource "aws_ec2_transit_gateway_route" "default" {
  for_each = local.environments

  destination_cidr_block         = "0.0.0.0/0"
  transit_gateway_attachment_id  = one(data.aws_ec2_transit_gateway_vpc_attachments.egress.ids)
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.environment[each.key].id
}
```

The module also creates blackholes for the three private ranges in each table and validates the environment name. The test covers all three rules:

```hcl
mock_provider "aws" {}

variables {
  transit_gateway_id = "tgw-0aaa"
  spokes = {
    payments = { environment = "prod", attachment_id = "tgw-attach-0aaa" }
    runners  = { environment = "nonprod", attachment_id = "tgw-attach-0bbb" }
  }
}

run "each_spoke_in_its_table" {
  assert {
    condition = (
      aws_ec2_transit_gateway_route_table_association.spoke["payments"].transit_gateway_route_table_id
      == aws_ec2_transit_gateway_route_table.environment["prod"].id
    )
    error_message = "payments should use the prod table."
  }
}

run "blocks_private_ranges" {
  command = plan

  assert {
    condition     = length(aws_ec2_transit_gateway_route.block) == 6
    error_message = "Each table needs all three blackholes."
  }
}

run "rejects_unknown_environment" {
  command = plan

  variables {
    spokes = {
      wrong = { environment = "staging", attachment_id = "tgw-attach-0ccc" }
    }
  }

  expect_failures = [var.spokes]
}
```

These are useful tests. The first catches a swapped key, the second catches a badly built loop, and the third makes sure the validation rejects what it should. All three pass:

```text
  run "each_spoke_in_its_table"... pass
  run "blocks_private_ranges"... pass
  run "rejects_unknown_environment"... pass
```

I ran it again with `-verbose`, which prints what was created:

```text
# aws_ec2_transit_gateway_route.default["prod"]:
resource "aws_ec2_transit_gateway_route" "default" {
    destination_cidr_block         = "0.0.0.0/0"
    id                             = "dobrxx1x"
    region                         = "lj345ilw"
    transit_gateway_route_table_id = "hvhefbb9"
}
```

A line is missing: `transit_gateway_attachment_id`. The mock returned an empty list of attachments, `one([])` became `null`, and Terraform treats a `null` argument as not set.

The problem exists outside the test too. In an account where nobody put the `role` tag on the attachment, the real lookup also comes back empty. The mock reproduced the worst case by accident, and I hadn't asked anything about it.

## The rule ended up in the module

My first attempt was an `assert` with `transit_gateway_attachment_id != ""`. It **passed**. To Terraform, `null` is different from empty text. With `!= null`, it failed as it should.

But a test only protects whoever runs the test. The rule "there is exactly one egress" holds in production too, so it went into the module, as a [postcondition](https://developer.hashicorp.com/terraform/language/validate) on the lookup:

```hcl
data "aws_ec2_transit_gateway_vpc_attachments" "egress" {
  filter {
    name   = "tag:role"
    values = ["egress"]
  }

  lifecycle {
    postcondition {
      condition     = length(self.ids) == 1
      error_message = "Expected one attachment with role=egress, found ${length(self.ids)}."
    }
  }
}
```

Now the original test breaks, which is good: it has to state which AWS response it is assuming. `override_data` does that, and a second `run` covers the empty lookup:

```hcl
mock_provider "aws" {
  override_data {
    target = data.aws_ec2_transit_gateway_vpc_attachments.egress
    values = { ids = ["tgw-attach-0eee"] }
  }
}

run "default_route_goes_to_egress" {
  assert {
    condition = alltrue([
      for route in aws_ec2_transit_gateway_route.default :
      route.transit_gateway_attachment_id == "tgw-attach-0eee"
    ])
    error_message = "The default route must point to the egress."
  }
}

run "rejects_missing_egress" {
  command = plan

  override_data {
    target = data.aws_ec2_transit_gateway_vpc_attachments.egress
    values = { ids = [] }
  }

  expect_failures = [data.aws_ec2_transit_gateway_vpc_attachments.egress]
}
```

## Other mistakes that got through

**An absurd ID.** I changed the Transit Gateway ID to `"banana"`. It passed. The mock doesn't know what exists in the account, and the provider doesn't check the format of that argument.

An invalid CIDR, `10.0.0.0/88`, was rejected even with the mock. The validations the provider does without asking AWS still apply.

**A change that takes the network down.** In two consecutive `run` blocks, I moved `runners` from `nonprod` to `prod` and compared the association's ID before and after:

```text
The association kept the same ID: 5ubblqlo and 5ubblqlo
```

To the mock, it was a simple update. With the real provider, switching tables [destroys and recreates the association](/blog/transit-gateway-excecoes-entre-ambientes.en), and the spoke has no route in the meantime. The mock doesn't apply the "this attribute forces a replacement" rule, so no test using it will flag one.

**A change that is never sent.** In the post on [existing networks in IPAM](/blog/ipam-como-incorporar-redes-existentes.en), turning off a pool's `auto_import` finished successfully and changed nothing, because provider 6.75.0 doesn't send the value `false`. I wrote the mocked test for that case, turning it on and off. Both steps pass. The mock stores what you asked for and returns the same value, without going through the provider code that has the defect.

## What can't be checked in a plan

I switched the first test to `command = plan` and it stopped with `Unknown condition value`. The table's ID only exists after the `apply`, and comparing two unknown values gives neither true nor false.

For that case I use `apply` with the mock. You can also pin a value in the plan with `override_during = plan`. I prefer `plan` for counts, keys, and validations, and `apply` for the links between resources.

## Which test catches which mistake

| Check | What it catches | What gets past it |
| --- | --- | --- |
| `terraform validate` | Syntax, types, and references | Logic with the actual values |
| `test` with a mock | Loops, keys, validations, links between resources | Replacements, provider defects, anything that depends on the account |
| Real provider `plan` over a state | Replacements and configuration drift | What the provider sends and what the API answers |
| `apply` against a fake API | What the provider sends | What AWS would accept |
| `apply` in a test account | Permissions, quotas, limits, and formats | Production traffic and scale |

No row replaces the one below it. The first two are cheap and run on every pull request. The real `plan` is usually in the pipeline already, and it only helps if someone reads the replacements. The fake API is worth it only when there is a concrete suspicion, such as a second plan that never comes out clean. The test account is the only one that confirms it works.

There is one case where `terraform test` creates real resources: forgetting `mock_provider`, since the default is `apply`. In a pipeline with credentials, I would treat that as a risk and give the mocked test job no credentials at all.

## What was tested

- **Examples:** Terraform 1.17.3 and AWS provider 6.75.0. Every result quoted came from an actual run, including the tests that passed and shouldn't have.
- **Fix:** the module with the postcondition failed with the default mock and passed with the tests above.
- **Association replacement and `auto_import`:** the real provider's behavior comes from the tests in the earlier posts, with a local state and a fake API.

Nothing was applied to an AWS account. The last row of the table is general experience and documentation, not a result of this example.

## What I'd take to the next project

- **Look at `-verbose` once per new test.** The defect showed up as a missing line, with no `fail` anywhere.
- **Declare the response of each `data`.** The mock's empty answer is an assumption nobody wrote down.
- **Make the test fail on purpose.** I only knew `!= ""` was useless because I was expecting red.
- **Put the rule in the module when it holds in production.** The test checks the rule, and whoever applies gets the same message.
- **Don't cite a mock as proof of a safe change.** It can't see a replacement.
- **Write down what was left out.** "Tested" without saying how lets the reader assume the last row of the table.
