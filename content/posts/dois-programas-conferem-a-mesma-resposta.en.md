---
title: 'I wrote the same rule twice, and the first version was wrong'
description: >-
  bornage verify answers whether the internet gets into a subnet through an
  internet gateway. A second program, written from scratch from the same rule,
  disagreed eight times. In all eight, the first one was wrong.
author: Caio Barbieri
category: IA e operação em nuvem
tags:
  - AWS
  - VPC
  - bornage
  - Testes
date: '2027-01-28'
published: true
coverImage: /images/posts/dois-juizes/capa.webp
---
The subnet is associated with a route table called `private`. That table's default route points to a NAT Gateway. Someone asks whether the internet can get in there, and the answer comes quickly: no, the route goes to the NAT.

But the same table has a second route, `::/0`, to an internet gateway. It's the IPv6 default route, and the column everyone looks at doesn't show it.

This environment is synthetic. I built it to show the question that the `verify` command of [bornage](https://github.com/caiolombello/bornage) answers. bornage is my read-only AWS inventory tool, and it was written with help from an AI assistant.

## A statement, not a list

Inventory commands return lists. Someone approving a network change has a different question: does this still hold?

`verify` takes a statement and a subnet or VPC:

```bash
bornage verify no-internet-gateway-path subnet-ad29ae06b7f5bdace \
  --snapshot after.json
```

This is the main part of the answer for the subnet in the opening:

```json
{
  "id": "subnet-ad29ae06b7f5bdace",
  "status": "violated",
  "because": ["route_to_internet_gateway"],
  "path": [
    "internet",
    "igw-e5f3dd3a996fcc1fe",
    "rtb-94fe598595b6cf051",
    "subnet-ad29ae06b7f5bdace"
  ],
  "default_route_target": "nat-157854e5b28b20b68"
}
```

`default_route_target` still shows the NAT. `path` shows where the internet gets in.

There are three possible answers:

| Answer | When |
| --- | --- |
| `violated` | Every step of the way was observed, and the path is in the answer |
| `satisfied` | Everything the answer depends on was read, and there is no path |
| `inconclusive` | Something wasn't read, or the route leaves what the model knows |

The third one is there so that a missing permission doesn't turn into good news. In another test, I took the table out of the file and marked the read as cut short. The answer was `inconclusive`, with the reason `route_table_not_visible`. The exit code is zero only when everything is `satisfied` and no read failed, so the command can stop a pipeline.

## The test that only knew what I knew

A wrong `satisfied` is the worst possible failure here. Someone trusts it and approves.

The Go code already had a table of cases and a random network generator. The generator built each network from the answer it should have, and checked that the program got there.

The limit is in the construction itself. If the answer comes before the network, only networks that the generator's author could imagine show up. A case forgotten in the code is also forgotten in the test.

## A second judge

The way out was to write the rule again. The second program was made from the [document that defines the rule](https://github.com/caiolombello/bornage/blob/v0.13.0/docs/adr/0012-verify.md), sharing no code with the first and with a different structure. The Go one builds a graph. The other searches the inventory rows for every question.

With two independent programs, nobody needs to know the right answer beforehand. You can generate strange networks, with data missing or contradicting itself, and ask both. When they disagree, at least one is wrong.

In the first comparison, over 20 thousand random networks, eight verdicts were different. **The Go code was wrong in all eight.** There were two defects:

- **Unknown equal to unknown.** A subnet whose VPC wasn't known matched a table whose VPC wasn't known either. Two missing facts became a match, and the result was `satisfied`.
- **Only the last exclusion counted.** VPC Block Public Access accepts exclusions. When there were two for the same subnet, the program kept one. That code was older than `verify` and was already in two published versions, inside other commands.

The second defect says more about the method. It wasn't in the new code, but in a reused piece, which already had tests and looked settled.

## How much each test sees

To measure it, 16 mistakes were put into the Go code on purpose, including the two real ones:

| Who looked | Mistakes found, out of 16 |
| --- | --- |
| Second judge | 16 |
| Table of cases | 14 |
| Random networks with a known answer | 8 |

The table of cases looks good here, but it already included the cases for the two real mistakes, because the second judge had found them first. The other two that it missed became cases as well.

## From the tests into the program

In version 0.12.0, the second judge existed only in the tests. In 0.13.0, it runs on every `verify` call:

- **Both agree:** the verdict stands.
- **They disagree:** the answer becomes `inconclusive`, with `judges_disagree`.
- **The second one fails:** the answer becomes `inconclusive`, with `judge_failed`.

It can withdraw a verdict and cannot create one. So a defect in it costs an answer, not an undue approval.

The second judge was written in [Blood](https://github.com/anomalyco/blood), a very new language that its own authors call an early pre-alpha. That's why it runs isolated, in WebAssembly, with no access to files, network or credentials. The language was my choice, because I wanted to use it. A second judge in Go would have found the same mistakes. What helps is writing the rule twice.

The measured cost was about 0.1 seconds per run and 3 MB in the binary. Every change to the rule is now made in two places.

## What it doesn't prove

- **The rule can be wrong.** Both judges follow the same document. If it describes AWS badly, both are wrong together.
- **The author is the same.** The programs share no code, but they can share a misunderstanding.
- **`satisfied` doesn't mean private.** A load balancer, a peering connection, a Transit Gateway or a VPN can still lead to the subnet. That's why the statement is named `no-internet-gateway-path`, and not `private`.

For packet paths across a large network, AWS has [Network Access Analyzer](https://docs.aws.amazon.com/vpc/latest/network-access-analyzer/what-is-network-access-analyzer.html), which knows far more resource types. `verify` answers a smaller question, also on a saved inventory, without creating anything in the account.

## What was tested

For this post, I ran version 0.13.0 with the synthetic data that ships in the repository and three inventory files: the original, one with the IPv6 route added and one with the read cut short. I also ran the `verify` tests: across the 20 thousand random networks, with 115,379 verdicts, the two judges didn't disagree. The 16 planted mistakes and the cost measurements come from the [records](https://github.com/caiolombello/bornage/blob/v0.13.0/docs/adr/0014-two-judges.md) of the [project](https://github.com/caiolombello/bornage/blob/v0.13.0/docs/adr/0013-blood.md), and I didn't repeat them. Nothing here ran against a real account.

## What I'd take to the next project

- **Name what is being claimed.** "Private" promises too much. A narrow statement can be checked.
- **Distrust a comparison between two blanks.** Null equal to null is a silent way to reach the wrong answer.
- **Write it again, don't translate it.** A copy in another language repeats the mistakes. The second version has to come from the rule.
- **Let the checker only veto.** Whoever checks shouldn't be able to approve alone.
- **Save this for what is expensive to get wrong.** Two implementations cost twice as much to maintain. Here the rule is small, and a wrong "yes" opens a network.
