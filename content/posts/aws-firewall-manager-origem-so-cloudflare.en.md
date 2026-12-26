---
title: 'AWS Firewall Manager: locking the origin to Cloudflare in every account'
description: >-
  Security groups, WAF and Network Firewall managed from one place. What
  Firewall Manager solves, the order to turn it on, and three places where
  "compliant" does not yet mean "protected".
author: Caio Barbieri
category: AWS networking and governance
tags:
  - AWS
  - Firewall Manager
  - AWS WAF
  - Cloudflare
  - Security
date: '2027-02-08'
published: true
coverImage: /images/posts/firewall-manager/capa.webp
---
The application sits behind Cloudflare. DNS points there, its WAF is on and the dashboard shows blocked attacks. But the load balancer in AWS still has a public address and a security group that accepts `0.0.0.0/0`. Anyone who finds that address talks straight to the origin, and all the protection at the edge is left out.

In one account, that takes ten minutes to fix. Across an organization, it becomes a management problem: each team has its own load balancers, its own Terraform and its own deadlines. Even if everyone fixes it today, the next load balancer is born open.

In a recent case, I used AWS Firewall Manager for this: managing security groups and WAFs so that only Cloudflare IPs reached the applications. I also used it to manage Network Firewall. This post covers the design I recommend, the order for turning on each part and the places where the dashboard goes green before the origin is closed.

The example is synthetic: accounts, IDs and names are fictional. The Cloudflare ranges are the public ones.

## What Firewall Manager is for

Firewall Manager does not filter packets. It distributes and watches the configuration of the services that do. You write a policy in the administrator account, set its scope by accounts, organizational units (OUs) and tags, and it applies the policy to what exists and to what gets created later.

That last part is what justifies the service. A shared Terraform module protects whoever uses it. A policy also reaches the load balancer created in the console on a Friday night, as long as it is in scope.

| Policy | What it distributes | Role in this design |
| --- | --- | --- |
| [Common security group](https://docs.aws.amazon.com/waf/latest/developerguide/security-group-policies-common.html) | Replicas of a primary security group | Only Cloudflare can open a connection to the load balancer |
| [Content audit](https://docs.aws.amazon.com/waf/latest/developerguide/security-group-policies-audit.html) | Nothing; it compares rules with a template and can fix them | Finds the security group that still accepts `0.0.0.0/0` |
| [WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-policies.html) | Web ACLs with mandatory rule groups | Repeats the list at the HTTP layer and checks which zone the request came from |
| [Network Firewall](https://docs.aws.amazon.com/waf/latest/developerguide/network-firewall-policies.html) | Firewalls, subnets and rules | Inspects what leaves the VPCs |

There are also policies for Shield Advanced, network ACLs, DNS Firewall and third-party firewalls.

Three things must exist before the first policy: AWS Organizations with a Firewall Manager administrator account, [RAM sharing](https://docs.aws.amazon.com/waf/latest/developerguide/enable-ram.html) enabled in the organization for Network Firewall, and [AWS Config](https://docs.aws.amazon.com/waf/latest/developerguide/enable-config.html) recording continuously in every account and Region. Config is the one that fails most quietly. If the recorder uses a role without permission for a resource type, the documentation warns that Firewall Manager does not see that error. The resource simply does not show up.

## One list, two layers

The Cloudflare ranges go in two places: the security group and the WAF. If each keeps its own copy, one day they will drift apart. So the list lives in a single file:

```hcl
locals {
  # Source: https://www.cloudflare.com/ips
  cloudflare_ipv4 = [
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22",
    "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
    "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22",
    "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
    "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  ]
  cloudflare_ipv6 = [
    "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32",
    "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29",
    "2c0f:f248::/32",
  ]
}

check "cloudflare_ranges" {
  data "http" "published" {
    url = "https://api.cloudflare.com/client/v4/ips"
  }

  assert {
    condition = (
      toset(jsondecode(data.http.published.response_body).result.ipv4_cidrs) == toset(local.cloudflare_ipv4) &&
      toset(jsondecode(data.http.published.response_body).result.ipv6_cidrs) == toset(local.cloudflare_ipv6)
    )
    error_message = "The list published by Cloudflare changed. Review it before applying."
  }
}
```

The `check` block compares the versioned list with the public API and only warns. Reading the API straight into the rules would be shorter, but it would hand the firewall of every account to an external response, with no review. Cloudflare says the ranges [change infrequently](https://developers.cloudflare.com/fundamentals/concepts/cloudflare-ip-addresses/) and that new ones are published before they go into production. There is time for a pull request, as long as someone sees the warning. A scheduled plan takes care of that.

When the list changes, add the new ranges to both layers, wait for them to propagate, and only then remove the old ones.

## The primary security group

The primary lives in the administrator account. Firewall Manager creates a replica in each VPC in scope and propagates changes.

```hcl
resource "aws_security_group" "cloudflare" {
  name        = "fms-edge-cloudflare"
  description = "Firewall Manager primary: 443 from Cloudflare only"
  vpc_id      = var.admin_vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "cloudflare" {
  for_each = toset(concat(local.cloudflare_ipv4, local.cloudflare_ipv6))

  security_group_id = aws_security_group.cloudflare.id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = strcontains(each.value, ":") ? null : each.value
  cidr_ipv6         = strcontains(each.value, ":") ? each.value : null
}

resource "aws_vpc_security_group_egress_rule" "targets" {
  security_group_id = aws_security_group.cloudflare.id
  ip_protocol       = "-1"
  cidr_ipv4         = "10.0.0.0/8"
}

resource "aws_fms_policy" "edge_sg" {
  name                  = "edge-cloudflare-sg"
  resource_type         = "AWS::ElasticLoadBalancingV2::LoadBalancer"
  exclude_resource_tags = false
  resource_tags         = { edge = "cloudflare" }
  remediation_enabled   = var.remediate_sg

  include_map {
    orgunit = var.ous
  }

  security_service_policy_data {
    type = "SECURITY_GROUPS_COMMON"
    managed_service_data = jsonencode({
      type                                     = "SECURITY_GROUPS_COMMON"
      securityGroups                           = [{ id = aws_security_group.cloudflare.id }]
      revertManualSecurityGroupChanges         = true
      exclusiveResourceSecurityGroupManagement = false
      applyToAllEC2InstanceENIs                = false
      includeSharedVPC                         = true
    })
  }

  depends_on = [
    aws_vpc_security_group_ingress_rule.cloudflare,
    aws_vpc_security_group_egress_rule.targets,
  ]
}
```

**CIDRs instead of a prefix list.** The first idea is usually a prefix list shared through RAM. The [documentation](https://docs.aws.amazon.com/waf/latest/developerguide/security-group-policies.html) says this use is not officially supported in Firewall Manager and may stop working. Since the primary is already the single place to edit, the prefix list is not much of a loss. That is 15 IPv4 rules and 7 IPv6 rules per port, within the [default quota](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html) of 60, counted separately for each family.

**The egress rule is not decoration.** The AWS provider removes the open egress rule that AWS creates by default in a new security group. Without an explicit rule, a load balancer that relies only on the replica receives the request and cannot reach its targets.

**The administrator account stays out of scope.** The primary lives there and has to remain manually editable. Since the scope is by OU, just leave its OU out.

**The tag decides who is in.** An internal load balancer should not get this policy, because its traffic does not come from Cloudflare. The tag separates the two cases. In exchange, anyone who forgets the tag falls out of scope, so the organization needs a separate report: every `internet-facing` load balancer without `edge=cloudflare`.

## First blind spot: security groups add up

With the policy applied and the dashboard green, the origin may still be open.

Security groups only have allow rules, and the rules of all associated groups are combined. If the load balancer already had a group accepting `0.0.0.0/0`, it now accepts `0.0.0.0/0` and Cloudflare too. The common policy guaranteed that the replica is there. It never promised that it is alone.

There are two ways to close it.

| Path | How it works | Watch out for |
| --- | --- | --- |
| Exclusive mode (`exclusiveResourceSecurityGroupManagement = true`) | Firewall Manager detaches any other security group from the resource | It breaks whatever depended on the old group |
| Content audit | The rules of tagged groups must fit within the Cloudflare template | The scope is per security group, ENI or instance, not per load balancer; the groups need the tag too |

The warning about exclusive mode deserves attention. Instances often accept traffic by naming the load balancer's security group as the source. If that group is removed from the load balancer, the rule still exists but stops matching, and the targets stop responding. This follows from how references between groups work. Treat the switch as a production change.

I prefer to start with the second option. The application's group loses all its ingress rules and stays attached, purely as an identity for the targets. Ingress comes only from the replica. The audit flags it if anyone adds an open rule back. Exclusive mode waits until no target depends on the old group.

There are also resources the common policy does not reach. It does not update security groups on Network Load Balancers. API Gateway and CloudFront do not even have a security group to receive the replica. For those two, the layer available is the WAF.

## The WAF repeats the list and adds proof

The WAF policy puts your rule groups before and after each account's own rules. The team still owns the rules in the middle, but cannot remove yours.

```hcl
resource "aws_wafv2_ip_set" "cloudflare" {
  for_each = {
    IPV4 = local.cloudflare_ipv4
    IPV6 = local.cloudflare_ipv6
  }

  name               = "cloudflare-${lower(each.key)}"
  scope              = "REGIONAL"
  ip_address_version = each.key
  addresses          = each.value
}

resource "aws_wafv2_rule_group" "origin" {
  name     = "origin-cloudflare-only"
  scope    = "REGIONAL"
  capacity = 20

  rule {
    name     = "block-outside-cloudflare"
    priority = 0

    action {
      block {}
    }

    statement {
      not_statement {
        statement {
          or_statement {
            statement {
              ip_set_reference_statement {
                arn = aws_wafv2_ip_set.cloudflare["IPV4"].arn
              }
            }
            statement {
              ip_set_reference_statement {
                arn = aws_wafv2_ip_set.cloudflare["IPV6"].arn
              }
            }
          }
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "outside-cloudflare"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "block-missing-zone-token"
    priority = 1

    action {
      block {}
    }

    statement {
      not_statement {
        statement {
          or_statement {
            statement {
              byte_match_statement {
                search_string         = var.current_token
                positional_constraint = "EXACTLY"
                field_to_match {
                  single_header {
                    name = "x-edge-token"
                  }
                }
                text_transformation {
                  priority = 0
                  type     = "NONE"
                }
              }
            }
            statement {
              byte_match_statement {
                search_string         = var.previous_token
                positional_constraint = "EXACTLY"
                field_to_match {
                  single_header {
                    name = "x-edge-token"
                  }
                }
                text_transformation {
                  priority = 0
                  type     = "NONE"
                }
              }
            }
          }
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "missing-zone-token"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "origin-cloudflare-only"
    sampled_requests_enabled   = true
  }
}

resource "aws_fms_policy" "edge_waf" {
  name                  = "edge-cloudflare-waf"
  resource_type_list    = ["AWS::ElasticLoadBalancingV2::LoadBalancer", "AWS::ApiGateway::Stage"]
  exclude_resource_tags = false
  resource_tags         = { edge = "cloudflare" }
  remediation_enabled   = var.remediate_waf

  include_map {
    orgunit = var.ous
  }

  security_service_policy_data {
    type = "WAFV2"
    managed_service_data = jsonencode({
      type = "WAFV2"
      preProcessRuleGroups = [{
        ruleGroupType              = "RuleGroup"
        ruleGroupArn               = aws_wafv2_rule_group.origin.arn
        overrideAction             = { type = var.waf_action }
        managedRuleGroupIdentifier = null
        excludeRules               = []
        sampledRequestsEnabled     = true
      }]
      postProcessRuleGroups                   = []
      defaultAction                           = { type = "ALLOW" }
      overrideCustomerWebACLAssociation       = false
      webACLSource                            = "RETROFIT_EXISTING"
      optimizeUnassociatedWebACL              = true
      sampledRequestsEnabledForDefaultActions = true
      loggingConfiguration                    = null
      customRequestHandling                   = null
      customResponse                          = null
    })
  }
}
```

The rule blocks whoever is **not** on the list, rather than allowing whoever is. The difference matters: an `Allow` action ends the evaluation, so managed rules and team rules would never see the very traffic that comes from the internet through Cloudflare.

Two fields in that JSON decide what happens to anyone who already has a WAF. `RETROFIT_EXISTING` reuses the existing web ACL, [where possible](https://docs.aws.amazon.com/waf/latest/developerguide/create-policy.html), and adds the policy's rule groups to it. `overrideCustomerWebACLAssociation = true` replaces the team's association with the Firewall Manager web ACL, and the rules that were there stop applying to that resource. Choose before turning on remediation. The third, `optimizeUnassociatedWebACL`, avoids creating an empty web ACL in every account in scope.

If any application uses CloudFront, it needs another rule group and another policy, with `CLOUDFRONT` scope, in `us-east-1`.

## Second blind spot: the IP belongs to every customer

Cloudflare itself describes the limit of this list. The ranges are [shared across customers](https://developers.cloudflare.com/fundamentals/security/protect-your-origin-server/), and a Cloudflare source IP does not prove that your zone's rules ran. Another account there can point at your origin and arrive from an allowed address.

The IP list is still worth it. It clears away scanners and anyone who found the address in a DNS history. But it answers "did it come from Cloudflare", and the question was "did it go through my zone".

| Proof | Who distributes it | What to consider |
| --- | --- | --- |
| Secret header | A Transform Rule in Cloudflare and the Firewall Manager rule group | The value is readable in the rule and in the Terraform state; it needs rotation |
| [Authenticated Origin Pulls](https://developers.cloudflare.com/ssl/origin-configuration/authenticated-origin-pull/) with your own certificate | Each listener, with [mTLS on the ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/mutual-authentication.html) | Stronger proof, out of Firewall Manager's reach |
| [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) | A connector in each environment | The origin no longer has a public address |

The second rule in the rule group implements the first option. A [Transform Rule](https://developers.cloudflare.com/rules/transform/request-header-modification/) sets `x-edge-token` on every request and overwrites anything the visitor sent. The WAF accepts two values, current and previous, so rotation has no moment when everything is rejected. One value per environment limits the damage of a leak.

For the most sensitive applications, I would add mTLS. Two details: the default Authenticated Origin Pulls certificate is shared across Cloudflare accounts, so you need to upload your own; and the ALB trust store should contain a certificate authority dedicated to the zone, because validating only the chain accepts any certificate that authority has issued.

### The visitor's IP moved

Behind a proxy, AWS WAF sees Cloudflare's IP. A per-IP rate limit starts counting every visitor behind that address as one and can block legitimate people.

Configure those rules to read the [forwarded IP](https://docs.aws.amazon.com/waf/latest/developerguide/waf-rule-statement-forwarded-ip-address.html) from `CF-Connecting-IP`. Only trust that header after proving that the request went through your zone. Before that, anyone who reaches the origin can write whatever they like in it. The rule that compares against the Cloudflare ranges does the opposite and should keep looking at the connection's IP.

## Third blind spot: a firewall that exists is not traffic inspected

Network Firewall answers a different question. Security groups and WAF decide who reaches the application. It decides who the application talks to, and that is where a compromised machine trying to get out tends to show up.

The policy offers three deployment models:

| Model | What Firewall Manager creates | When to choose it |
| --- | --- | --- |
| Distributed | A firewall and subnets in each VPC in scope | VPCs with their own internet egress |
| Centralized | Endpoints in an inspection VPC | A network with a [hub and central egress](/blog/hub-and-spoke-aws-caminho-do-trafego.en) |
| Import existing | Nothing; it takes over the rules of the firewalls you name | You already have firewalls and only want to standardize |

An example of the distributed model, with a list of allowed domains:

```hcl
resource "aws_networkfirewall_rule_group" "egress" {
  name     = "egress-allowed-domains"
  type     = "STATEFUL"
  capacity = 100

  rule_group {
    rules_source {
      rules_source_list {
        generated_rules_type = "ALLOWLIST"
        target_types         = ["HTTP_HOST", "TLS_SNI"]
        targets              = [".amazonaws.com", ".example.com"]
      }
    }
  }
}

resource "aws_fms_policy" "egress" {
  name                  = "egress-network-firewall"
  resource_type         = "AWS::EC2::VPC"
  exclude_resource_tags = false
  resource_tags         = { egress = "inspected" }
  remediation_enabled   = var.remediate_egress

  include_map {
    orgunit = var.ous
  }

  security_service_policy_data {
    type = "NETWORK_FIREWALL"
    managed_service_data = jsonencode({
      type                                           = "NETWORK_FIREWALL"
      networkFirewallStatelessRuleGroupReferences    = []
      networkFirewallStatelessDefaultActions         = ["aws:forward_to_sfe"]
      networkFirewallStatelessFragmentDefaultActions = ["aws:forward_to_sfe"]
      networkFirewallStatelessCustomActions          = []
      networkFirewallStatefulRuleGroupReferences = [
        { resourceARN = aws_networkfirewall_rule_group.egress.arn }
      ]
      networkFirewallOrchestrationConfig = {
        singleFirewallEndpointPerVPC = false
        allowedIPV4CidrList          = []
        routeManagementAction        = "MONITOR"
        routeManagementTargetTypes   = ["InternetGateway"]
      }
      networkFirewallLoggingConfiguration = {
        logDestinationConfigs = [{
          logDestinationType = "S3"
          logType            = "ALERT"
          logDestination     = { bucketName = var.logs_bucket }
        }]
        overrideExistingConfig = true
      }
    })
  }
}
```

Firewall Manager creates the firewall, the subnets and their route table. [The routes of your own subnets remain yours](https://docs.aws.amazon.com/waf/latest/developerguide/fms-manage-vpc-route-tables.html). Until someone points them at the endpoint, the firewall exists, is billed and does not see a single packet.

`MONITOR` mode helps find that hole, with limits:

- It only watches routes to the internet gateway. A bypass through the NAT gateway does not show up.
- It does not work in the centralized model. There, checking is up to you, in the VPC and [Transit Gateway](/blog/transit-gateway-excecoes-entre-ambientes.en) route tables.
- Once on, it cannot be turned off in that policy.

How the policy [creates subnets](https://docs.aws.amazon.com/waf/latest/developerguide/fms-manage-firewall-subnets.html) cannot be changed later either. Each one takes a `/28`. If a zone has no room, its traffic has to cross to another zone's endpoint; if the whole VPC has no room, the firewall is not created. Reserve that space in the [address plan](/blog/ipam-multi-account-hierarquia-de-pools.en) first.

The domain list blocks only HTTP and TLS outside it, in the default evaluation order. Other protocols still go through and need rules of their own.

## The order for turning it on

The WAF comes before the security group for a practical reason: it can count without blocking. A security group drops the connection silently, and you find out about the forgotten partner when they call.

1. **Report only.** Every policy with `remediation_enabled = false`. Check that the number of resources in scope matches your inventory. If it is lower, look into AWS Config and the tags.
2. **WAF counting in a pilot OU.** Remediation on and `waf_action = "COUNT"`. The metrics and samples of the two rules show who still comes in from outside: monitoring, a partner webhook, an old integration that uses the load balancer's name.
3. **WAF blocking in the pilot.** Once the count is explained, `waf_action = "NONE"` gives the rules their block action back.
4. **Security group replica.** It only adds permission, so the risk is low. Then remove the open rules from the application groups and turn on the audit.
5. **The next OUs,** one at a time, with the same script.

Network Firewall follows a separate track, because it changes routes. Start with alert rules, in a non-production VPC. The domain list in the example already blocks, so it is the destination: build it from what the alerts show.

It is worth keeping a permanent pilot, with its own policy and primary. One wrong line in the production primary reaches every account. The same force that fixes everything also breaks everything.

## Two owners for the same resource

The team declares the load balancer in its Terraform, with a list of security groups. Firewall Manager adds the replica. In the next plan, after Terraform reads the real state, this shows up (excerpt):

```text
  # aws_lb.shop will be updated in-place
      ~ security_groups = [
          - "sg-0fff1111aaaa2222b",
            # (1 unchanged element hidden)
        ]
```

The team's `apply` removes the replica, Firewall Manager puts it back, and they keep at it. The documentation recommends configurations that do not fight over the same resource. On the application side, that means giving up this attribute:

```hcl
resource "aws_lb" "shop" {
  name               = "shop"
  load_balancer_type = "application"
  security_groups    = [aws_security_group.shop.id]
  subnets            = var.public_subnets
  tags               = { edge = "cloudflare" }

  lifecycle {
    ignore_changes = [security_groups]
  }
}
```

The price is that Terraform also stops noticing other changes to that list. The audit policy is what notices now, one more reason not to skip it. In the WAF, the mode that reuses the existing web ACL helps for the same reason: the association still belongs to the team.

On the administrator side, two fields deserve a second look in the pull request. `exclude_resource_tags` flips the meaning of the tags: in the plan it is one quiet line, `false -> true`, and the policy starts applying to every resource except the tagged ones. And `delete_all_policy_resources` is on by default in the [provider](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/fms_policy): deleting the policy also asks for a cleanup of what it created.

## Exceptions and emergencies

**An exception** without a deadline becomes the rule. I would record each one with an owner, a reason and a date, and open the access in a separate, narrow security group. Removing the tag from the load balancer satisfies the request, but it takes away both layers at once.

**An emergency** needs an agreed path. With `revertManualSecurityGroupChanges`, the edit made on the replica at three in the morning is undone. Whoever is on call needs to know that the change happens in the primary, in the administrator account, and needs access to it. A useful detail for that moment: deleting every rule from the primary does not close the replicas. They stay on the last version that had rules.

**If Cloudflare goes down,** the locked origin is unreachable by any other path. That is the expected result of the design, and the decision to open an alternative should be made before the incident.

**Leaving the scope is misleading.** The [general rule](https://docs.aws.amazon.com/waf/latest/developerguide/policy-scope.html) is that a resource that loses the tag keeps its protection, but Firewall Manager stops looking after it. For web ACLs, the documentation has passages that disagree on whether the association is undone. Test the exit with a pilot resource before relying on either behavior.

## What it costs and when not to use it

The [list price](https://aws.amazon.com/firewall-manager/pricing/) is US$100 per policy, per Region, per month. The three policies in the example, in two Regions, add up to US$600. The content audit is one more. AWS Config rules and recordings, web ACLs and Network Firewall endpoints are billed separately, and in the distributed model the endpoints multiply by VPC and by zone. For Shield Advanced subscribers, the page says WAF and Shield policies are included.

With two or three accounts and a single team, a Terraform module and an AWS Config rule do the job for less. Firewall Manager starts to pay off when nobody can list every load balancer from memory anymore.

AWS also has [Network Security Manager](https://aws.amazon.com/network-security-manager/), which is newer and offers policy drafts and rollback. It covers WAF and Shield Advanced. Since this design also depends on security groups and Network Firewall, Firewall Manager is the choice here.

## How to prove it is closed

The compliance dashboard says the configuration is in place. The original question calls for a test from outside:

```bash
# Straight to the origin: should fail or return 403
curl -sS -o /dev/null -w '%{http_code}\n' --max-time 10 \
  --connect-to shop.example.com:443:shop-123456.sa-east-1.elb.amazonaws.com:443 \
  https://shop.example.com/

# Through Cloudflare: should respond normally
curl -sS -o /dev/null -w '%{http_code}\n' https://shop.example.com/
```

The first command keeps the site's name in TLS and in the `Host` header, but connects to the load balancer. With the security group closed, the result is a timeout. With only the WAF, it is `403`. Run it from an ordinary network, outside Cloudflare, for every public load balancer on the list, and keep it scheduled. Automatic remediation is not instant: for EC2 interfaces, the documentation mentions up to [six hours](https://docs.aws.amazon.com/waf/latest/developerguide/security-group-policies.html) for a change to be detected.

It does not cover the second blind spot. For that, point a record from a test zone at the same load balancer, access it through that zone, without the token, and expect `403`.

## What was tested

- **Terraform:** `fmt`, `validate` and `plan` on version 1.17.3, with the AWS 6.75.0 and HTTP 3.6.3 providers and fake credentials.
- **Cloudflare list:** the `check` passed against the public API on 2026-12-25 and warned when I removed one range from the local copy.
- **The security group conflict:** `plan` with a hand-built state. Without `ignore_changes`, Terraform removes the replica; with it, the removal drops out of the plan.
- **Flipping the tags:** `plan` with a hand-built state, changing `exclude_resource_tags`. The policy is updated in place, although the provider documentation says it is recreated.
- **Policy JSON:** I compared the fields with the [API examples](https://docs.aws.amazon.com/fms/2018-01-01/APIReference/API_SecurityServicePolicyData.html). The provider treats `managed_service_data` as text, so a green plan does not prove that Firewall Manager accepts the content.

The code in this post was not applied to an AWS account. The Firewall Manager behavior described here comes from the documentation. Run the first `apply` with remediation off.

## What I'd take to the next project

- **Ask what green means.** A replica attached, a web ACL present and a firewall created are three different things from a closed origin.
- **Count before blocking.** The WAF shows who depends on direct access. The security group just refuses.
- **Treat the IP as the first filter.** Proof that a request went through your zone comes from the token or the certificate.
- **Give each attribute one owner.** Two automations fixing the same field never finish.
- **Keep a permanent pilot.** The policy's reach is the mistake's reach.
- **Test from outside.** One `curl` straight at the origin is worth more than the dashboard.
