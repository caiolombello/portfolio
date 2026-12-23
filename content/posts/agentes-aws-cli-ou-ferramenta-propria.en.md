---
title: 'AWS CLI or a purpose-built tool for agents? Errors dropped, tokens did not'
description: >-
  Two models answered the same questions about a real AWS account, with the AWS
  CLI and with bornage. The smaller model made fewer mistakes, the larger one
  didn't need the tool, and the token savings never showed up.
author: Caio Barbieri
category: AI and cloud operations
tags:
  - AWS
  - AI agents
  - MCP
  - AWS CLI
  - bornage
date: '2026-12-23'
published: true
coverImage: /images/posts/agentes-aws-cli/capa.webp
---
An agent gets read access to an AWS account and a question: which certificates expire in the next 30 days? It runs `aws acm list-certificates`, gets an empty list, repeats the query in 16 other Regions, and concludes that there are no certificates at all. The certificate was there, in the first Region it checked.

[bornage](https://caiolombello.github.io/bornage/) is a CLI and MCP server that gives agents read operations only, in accounts declared in a file. The hypothesis was that it would reduce three problems of the plain AWS CLI: context spent on long output, wrong queries, and reads outside the requested scope. This post shows what held up and what didn't.

## The test

The account had about 85 resources, many of them created with Terraform just for this: instances, volumes, a load balancer, databases, a certificate, and networking. There were twelve routine questions, such as:

- Which EBS volumes are not attached to anything?
- Which RDS instances would be affected if this security group changed?
- Which public IP do instances in this subnet appear to come from on the internet?
- Which certificates expire within 30 days?

Each question ran three times per model and per tool, and a script checked the answers.

| Model | Tool | Correct | Read another Region | Input tokens | Cost per question |
| --- | --- | ---: | ---: | ---: | ---: |
| Haiku 5.5 | AWS CLI | 32/36 | 5/33 | 10,719 | $0.0011 |
| Haiku 5.5 | bornage | 36/36 | 0/33 | 15,907 | $0.0011 |
| Sonnet 5.5 | AWS CLI | 36/36 | 0/33 | 8,007 | $0.0101 |
| Sonnet 5.5 | bornage | 36/36 | 0/33 | 11,045 | $0.0119 |

The "Read another Region" column leaves out the only question that was about another Region.

## The token savings never showed up

With both models, bornage used more input tokens. They already write good `--query` expressions, which return only the answer. bornage adds an envelope with the account, the Region, and what was left out, and its instructions go along with every request.

With Sonnet, the accuracy was the same for about 18% more. For a model of that size, in a small account and with a tightly scoped role, the AWS CLI was enough.

## Where the tool made a difference

**Certificates.** Without the `--includes` parameter, [`list-certificates`](https://docs.aws.amazon.com/cli/latest/reference/acm/list-certificates.html) doesn't return elliptic curve certificates, and the one in the account was one of them. Haiku was wrong in all three runs. In one it answered: "No ACM certificates exist in this account". Faced with the same empty list, Sonnet repeated the query asking for every key type and got it right. bornage always asks for all of them.

This mistake is hard to notice: the command works, the exit code is zero, and the answer comes with no caveat.

**Scope.** In 5 of 33 runs, Haiku read other Regions even though the question was about a single one. Three were the certificate runs, where it swept all 17 enabled Regions. The other two were about Elastic IPs, and there an organization policy denied access. In one of them it had the right IP but answered `null` because it couldn't confirm the remaining Regions.

bornage has no parameter for leaving the configured target. An instruction in the prompt asks the agent to stay in scope; the missing parameter leaves it no choice.

## Where bornage lost

The same account then received security groups until it reached 1,010, and the test gained three questions about them. Across both models, the AWS CLI got 18 of 18 right. bornage got 8.

The cause was a limit of 1,000 items per read. bornage did warn that the list was cut, but a warning doesn't answer the question. With the limit at 10,000, the result went to 18 of 18.

The change cost no context. What reaches the model is the output, which has its own, smaller limit. The read could grow without the agent receiving a single extra token.

## What this test doesn't prove

- It was one account, one Region, and two models from the same vendor, with three runs per question.
- The questions came from the bornage project itself, and eight of the twelve were also used to improve it.
- On the four written afterwards, both tools got everything right, and bornage used more tokens.

## What to take to your own tool

- **Look for the API's silent omissions.** A default that hides results misleads more than an error message.
- **Remove the parameter instead of writing the rule.** What the tool doesn't accept doesn't depend on the model's obedience.
- **Separate the read limit from the output limit.** Only the second one protects the context.
- **Test with the smaller model.** That's where the difference showed up; the larger one worked around the problem on its own.
- **Measure tokens before promising savings.** Here the hypothesis didn't hold.

The questions, the script, and the full results are in the [evaluation published in the repository](https://github.com/caiolombello/bornage/blob/main/docs/agent-evaluation.md).
