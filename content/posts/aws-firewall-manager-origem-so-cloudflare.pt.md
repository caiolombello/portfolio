---
title: 'AWS Firewall Manager: como fechar a origem para a Cloudflare em todas as contas'
description: >-
  Security groups, WAF e Network Firewall administrados de um lugar só. O que
  o Firewall Manager resolve, em que ordem ligar e os três pontos em que
  "em conformidade" ainda não quer dizer "protegido".
author: Caio Barbieri
category: Redes e governança AWS
tags:
  - AWS
  - Firewall Manager
  - AWS WAF
  - Cloudflare
  - Segurança
date: '2027-02-08'
published: true
coverImage: /images/posts/firewall-manager/capa.webp
---
A aplicação está atrás da Cloudflare. O DNS aponta para lá, o WAF de lá está ligado e o painel mostra ataques bloqueados. Só que o load balancer na AWS continua com um endereço público e um security group que aceita `0.0.0.0/0`. Quem descobre esse endereço conversa direto com a origem, e toda a proteção da borda fica de fora.

Em uma conta, isso se corrige em dez minutos. Em uma organização inteira, vira um problema de administração: cada time tem seus load balancers, seu Terraform e sua urgência. Mesmo que todos corrijam hoje, o próximo load balancer nasce aberto.

Em um caso recente, usei o AWS Firewall Manager para isso: gerenciar os security groups e os WAFs de modo que só os IPs da Cloudflare chegassem às aplicações. Usei também para administrar o Network Firewall. Este post reúne o desenho que recomendo, a ordem para ligar cada parte e os pontos em que o painel fica verde antes de a origem estar fechada.

O exemplo é sintético: contas, IDs e nomes são fictícios. As faixas da Cloudflare são as públicas.

## Para que serve o Firewall Manager

O Firewall Manager não filtra pacotes. Ele distribui e vigia a configuração dos serviços que filtram. Você escreve uma política na conta administradora, define o escopo por contas, unidades organizacionais (OUs) e tags, e ele a aplica no que existe e no que for criado depois.

É essa última parte que justifica o serviço. Um módulo de Terraform compartilhado protege quem o usa. Uma política alcança também o load balancer criado pelo console na sexta à noite, desde que ele esteja no escopo.

| Política | O que ela distribui | Papel neste desenho |
| --- | --- | --- |
| [Security group comum](https://docs.aws.amazon.com/waf/latest/developerguide/security-group-policies-common.html) | Réplicas de um security group primário | Só a Cloudflare abre conexão com o load balancer |
| [Auditoria de conteúdo](https://docs.aws.amazon.com/waf/latest/developerguide/security-group-policies-audit.html) | Nada; compara regras com um modelo e pode corrigi-las | Encontra o security group que ainda aceita `0.0.0.0/0` |
| [WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-policies.html) | Web ACLs com rule groups obrigatórios | Repete a lista na camada HTTP e confere de qual zona veio a requisição |
| [Network Firewall](https://docs.aws.amazon.com/waf/latest/developerguide/network-firewall-policies.html) | Firewalls, sub-redes e regras | Inspeciona o que sai das VPCs |

Há políticas também para Shield Advanced, network ACLs, DNS Firewall e firewalls de terceiros.

Antes da primeira política, três coisas precisam existir: AWS Organizations com uma conta administradora do Firewall Manager, o [compartilhamento do RAM](https://docs.aws.amazon.com/waf/latest/developerguide/enable-ram.html) habilitado na organização para o Network Firewall e o [AWS Config](https://docs.aws.amazon.com/waf/latest/developerguide/enable-config.html) gravando de forma contínua em cada conta e Região. O Config é o que mais falha em silêncio. Se o gravador usa uma role sem permissão para um tipo de recurso, a documentação avisa que o Firewall Manager não enxerga esse erro. O recurso simplesmente não aparece.

## Uma lista, duas camadas

As faixas da Cloudflare entram em dois lugares: no security group e no WAF. Se cada um tiver sua cópia, um dia elas divergem. Então a lista fica em um arquivo só:

```hcl
locals {
  # Fonte: https://www.cloudflare.com/ips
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

check "faixas_da_cloudflare" {
  data "http" "publicadas" {
    url = "https://api.cloudflare.com/client/v4/ips"
  }

  assert {
    condition = (
      toset(jsondecode(data.http.publicadas.response_body).result.ipv4_cidrs) == toset(local.cloudflare_ipv4) &&
      toset(jsondecode(data.http.publicadas.response_body).result.ipv6_cidrs) == toset(local.cloudflare_ipv6)
    )
    error_message = "A lista publicada pela Cloudflare mudou. Revise antes de aplicar."
  }
}
```

O bloco `check` compara a lista versionada com a API pública e só avisa. Ler a API direto nas regras seria mais curto, mas entregaria o firewall de todas as contas a uma resposta externa, sem revisão. A Cloudflare diz que as faixas [mudam pouco](https://developers.cloudflare.com/fundamentals/concepts/cloudflare-ip-addresses/) e que as novas são publicadas antes de entrar em produção. Há tempo para um pull request, desde que alguém veja o aviso. Um plano agendado resolve isso.

Quando a lista mudar, adicione as faixas novas nas duas camadas, espere a propagação e só depois remova as antigas.

## O security group primário

O primário fica na conta administradora. O Firewall Manager cria uma réplica em cada VPC do escopo e propaga as alterações.

```hcl
resource "aws_security_group" "cloudflare" {
  name        = "fms-borda-cloudflare"
  description = "Primario do Firewall Manager: 443 somente da Cloudflare"
  vpc_id      = var.vpc_administradora_id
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

resource "aws_vpc_security_group_egress_rule" "destinos" {
  security_group_id = aws_security_group.cloudflare.id
  ip_protocol       = "-1"
  cidr_ipv4         = "10.0.0.0/8"
}

resource "aws_fms_policy" "borda_sg" {
  name                  = "borda-cloudflare-sg"
  resource_type         = "AWS::ElasticLoadBalancingV2::LoadBalancer"
  exclude_resource_tags = false
  resource_tags         = { borda = "cloudflare" }
  remediation_enabled   = var.corrigir_sg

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
    aws_vpc_security_group_egress_rule.destinos,
  ]
}
```

**CIDRs em vez de prefix list.** A primeira ideia costuma ser uma prefix list compartilhada pelo RAM. A [documentação](https://docs.aws.amazon.com/waf/latest/developerguide/security-group-policies.html) diz que esse uso não tem suporte oficial no Firewall Manager e pode parar de funcionar. Como o primário já é o ponto único de edição, a prefix list faz pouca falta. São 15 regras IPv4 e 7 IPv6 por porta, dentro da [cota padrão](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html) de 60, contada separadamente para cada família.

**A regra de saída não é enfeite.** O provider AWS remove a saída liberada que a AWS cria por padrão em um security group novo. Sem uma regra explícita, um load balancer que dependa só da réplica recebe a requisição e não alcança os destinos.

**A conta administradora fica fora do escopo.** O primário mora nela e precisa continuar sob edição manual. Como o escopo é por OU, basta não incluir a dela.

**A tag escolhe quem entra.** Um load balancer interno não deve receber essa política, porque o tráfego dele não vem da Cloudflare. A tag separa os dois casos. Em troca, quem esquecer a tag fica fora do escopo, então a organização precisa de um relatório à parte: todo load balancer `internet-facing` sem `borda=cloudflare`.

## Primeiro ponto cego: security groups somam

Com a política aplicada e o painel verde, a origem pode continuar aberta.

Security groups só têm regras de permissão, e as de todos os grupos associados se somam. Se o load balancer já tinha um grupo aceitando `0.0.0.0/0`, ele agora aceita `0.0.0.0/0` e também a Cloudflare. A política comum garantiu que a réplica está lá. Ela não prometeu que está sozinha.

Há dois jeitos de fechar.

| Caminho | Como funciona | Cuidado |
| --- | --- | --- |
| Modo exclusivo (`exclusiveResourceSecurityGroupManagement = true`) | O Firewall Manager desassocia qualquer outro security group do recurso | Derruba o que dependia do grupo antigo |
| Auditoria de conteúdo | As regras dos grupos marcados precisam caber no modelo da Cloudflare | O escopo é por security group, ENI ou instância, e não por load balancer; os grupos também precisam de tag |

O cuidado do modo exclusivo merece atenção. É comum a instância aceitar tráfego citando o security group do load balancer como origem. Se esse grupo é removido do load balancer, a regra continua existindo, mas deixa de casar, e os destinos param de responder. Isso decorre de como a referência entre grupos funciona. Trate a troca como mudança em produção.

Prefiro começar pela segunda opção. O grupo da aplicação perde todas as regras de entrada e continua associado, apenas como identidade para os destinos. A entrada vem só da réplica. A auditoria acusa se alguém recolocar uma regra aberta. O modo exclusivo fica para quando nenhum destino depender mais do grupo antigo.

Também há recursos que a política comum não alcança. Ela não atualiza os security groups de Network Load Balancers. API Gateway e CloudFront nem têm security group para receber a réplica. Para estes dois, a camada disponível é o WAF.

## O WAF repete a lista e acrescenta uma prova

A política de WAF coloca rule groups seus antes e depois das regras de cada conta. O time continua dono das regras do meio, sem poder tirar as suas.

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

resource "aws_wafv2_rule_group" "origem" {
  name     = "origem-somente-cloudflare"
  scope    = "REGIONAL"
  capacity = 20

  rule {
    name     = "bloqueia-fora-da-cloudflare"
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
      metric_name                = "fora-da-cloudflare"
      sampled_requests_enabled   = true
    }
  }

  rule {
    name     = "bloqueia-sem-token-da-zona"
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
                search_string         = var.token_atual
                positional_constraint = "EXACTLY"
                field_to_match {
                  single_header {
                    name = "x-borda-token"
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
                search_string         = var.token_anterior
                positional_constraint = "EXACTLY"
                field_to_match {
                  single_header {
                    name = "x-borda-token"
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
      metric_name                = "sem-token-da-zona"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "origem-somente-cloudflare"
    sampled_requests_enabled   = true
  }
}

resource "aws_fms_policy" "borda_waf" {
  name                  = "borda-cloudflare-waf"
  resource_type_list    = ["AWS::ElasticLoadBalancingV2::LoadBalancer", "AWS::ApiGateway::Stage"]
  exclude_resource_tags = false
  resource_tags         = { borda = "cloudflare" }
  remediation_enabled   = var.corrigir_waf

  include_map {
    orgunit = var.ous
  }

  security_service_policy_data {
    type = "WAFV2"
    managed_service_data = jsonencode({
      type = "WAFV2"
      preProcessRuleGroups = [{
        ruleGroupType              = "RuleGroup"
        ruleGroupArn               = aws_wafv2_rule_group.origem.arn
        overrideAction             = { type = var.acao_waf }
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

A regra bloqueia quem **não** está na lista, em vez de permitir quem está. A diferença importa: uma ação `Allow` encerra a avaliação, e as regras gerenciadas e as do time deixariam de ver justamente o tráfego que vem da internet pela Cloudflare.

Dois campos desse JSON decidem o que acontece com quem já tem WAF. `RETROFIT_EXISTING` aproveita a web ACL existente, [onde for possível](https://docs.aws.amazon.com/waf/latest/developerguide/create-policy.html), e acrescenta a ela os rule groups da política. Já `overrideCustomerWebACLAssociation = true` troca a associação do time pela web ACL do Firewall Manager, e as regras que estavam lá deixam de valer para aquele recurso. Escolha antes de ligar a correção. O terceiro, `optimizeUnassociatedWebACL`, evita criar uma web ACL vazia em cada conta do escopo.

Se alguma aplicação usa CloudFront, ela precisa de outro rule group e outra política, com escopo `CLOUDFRONT`, em `us-east-1`.

## Segundo ponto cego: o IP é de todos os clientes

A própria Cloudflare descreve o limite dessa lista. As faixas são [compartilhadas entre clientes](https://developers.cloudflare.com/fundamentals/security/protect-your-origin-server/), e um IP de origem da Cloudflare não prova que as regras da sua zona foram executadas. Outra conta de lá pode apontar para a sua origem e chegar por um endereço permitido.

A lista de IPs continua valendo a pena. Ela tira da frente os scanners e quem achou o endereço em um histórico de DNS. Mas ela responde "veio da Cloudflare", e a pergunta era "passou pela minha zona".

| Prova | Quem distribui | O que considerar |
| --- | --- | --- |
| Cabeçalho secreto | Transform Rule na Cloudflare e o rule group do Firewall Manager | O valor fica legível na regra e no state do Terraform; exige rotação |
| [Authenticated Origin Pulls](https://developers.cloudflare.com/ssl/origin-configuration/authenticated-origin-pull/) com certificado próprio | Cada listener, com [mTLS no ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/mutual-authentication.html) | Prova mais forte, fora do alcance do Firewall Manager |
| [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) | Um conector em cada ambiente | A origem deixa de ter endereço público |

A segunda regra do rule group faz a primeira opção. Uma [Transform Rule](https://developers.cloudflare.com/rules/transform/request-header-modification/) define `x-borda-token` em cada requisição e sobrescreve o que o visitante tiver enviado. O WAF aceita dois valores, o atual e o anterior, para que a rotação não tenha um instante em que tudo é recusado. Um valor por ambiente limita o estrago de um vazamento.

Para as aplicações mais sensíveis, eu acrescentaria o mTLS. Dois detalhes: o certificado padrão do Authenticated Origin Pulls é compartilhado entre as contas da Cloudflare, então é preciso enviar o seu; e o trust store do ALB deve conter uma autoridade certificadora dedicada à zona, porque validar só a cadeia aceita qualquer certificado que ela tenha emitido.

### O IP do visitante mudou de lugar

Atrás de um proxy, o WAF da AWS vê o IP da Cloudflare. Uma regra de limite de requisições por IP passa a contar todos os visitantes daquele endereço como um só e pode bloquear gente legítima.

Configure essas regras para ler o [IP encaminhado](https://docs.aws.amazon.com/waf/latest/developerguide/waf-rule-statement-forwarded-ip-address.html) em `CF-Connecting-IP`. Só confie nesse cabeçalho depois de provar que a requisição passou pela sua zona. Antes disso, quem alcança a origem escreve nele o que quiser. A regra que compara com as faixas da Cloudflare faz o contrário e deve continuar olhando o IP da conexão.

## Terceiro ponto cego: firewall criado não é tráfego inspecionado

O Network Firewall cuida de outra pergunta. Security group e WAF decidem quem chega à aplicação. Ele decide com quem a aplicação fala, e é onde uma máquina comprometida tentando sair costuma aparecer.

A política oferece três formas de implantação:

| Modelo | O que o Firewall Manager cria | Quando escolher |
| --- | --- | --- |
| Distribuído | Firewall e sub-redes em cada VPC do escopo | VPCs com saída própria para a internet |
| Centralizado | Endpoints em uma VPC de inspeção | Rede com [hub e saída central](/blog/hub-and-spoke-aws-caminho-do-trafego.pt) |
| Importar existentes | Nada; passa a gerir as regras dos firewalls que você indicar | Quem já tem firewalls e quer só padronizar |

Um exemplo do modelo distribuído, com uma lista de domínios permitidos:

```hcl
resource "aws_networkfirewall_rule_group" "saida" {
  name     = "saida-dominios-permitidos"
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

resource "aws_fms_policy" "saida" {
  name                  = "saida-network-firewall"
  resource_type         = "AWS::EC2::VPC"
  exclude_resource_tags = false
  resource_tags         = { saida = "inspecionada" }
  remediation_enabled   = var.corrigir_saida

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
        { resourceARN = aws_networkfirewall_rule_group.saida.arn }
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
          logDestination     = { bucketName = var.bucket_logs }
        }]
        overrideExistingConfig = true
      }
    })
  }
}
```

O Firewall Manager cria o firewall, as sub-redes e a tabela de rotas delas. [As rotas das suas sub-redes continuam com você](https://docs.aws.amazon.com/waf/latest/developerguide/fms-manage-vpc-route-tables.html). Até alguém apontá-las para o endpoint, o firewall existe, é cobrado e não vê um pacote.

O modo `MONITOR` ajuda a achar esse buraco, com limites:

- Ele acompanha só rotas para o internet gateway. Um desvio pelo NAT gateway não aparece.
- Não funciona no modelo centralizado. Ali, a conferência é sua, nas tabelas da VPC e do [Transit Gateway](/blog/transit-gateway-excecoes-entre-ambientes.pt).
- Depois de ligado, não pode ser desligado naquela política.

A forma como a política [cria sub-redes](https://docs.aws.amazon.com/waf/latest/developerguide/fms-manage-firewall-subnets.html) também não muda depois. Cada uma ocupa um `/28`. Se faltar espaço em uma zona, o tráfego dela precisa cruzar para o endpoint de outra; se faltar na VPC inteira, o firewall não é criado. Reserve esse espaço no [plano de endereços](/blog/ipam-multi-account-hierarquia-de-pools.pt) antes.

A lista de domínios bloqueia só HTTP e TLS fora dela, na ordem de avaliação padrão. Outros protocolos seguem passando e pedem regras próprias.

## A ordem para ligar

O WAF vem antes do security group, por um motivo prático: ele sabe contar sem bloquear. Um security group recusa a conexão em silêncio, e você descobre o parceiro esquecido quando ele telefona.

1. **Só relatório.** Todas as políticas com `remediation_enabled = false`. Confira se o número de recursos no escopo bate com o inventário. Se vier menor, investigue o AWS Config e as tags.
2. **WAF contando em uma OU piloto.** Correção ligada e `acao_waf = "COUNT"`. As métricas e as amostras das duas regras mostram quem ainda chega por fora: monitoramento, webhook de parceiro, integração antiga que usa o nome do load balancer.
3. **WAF bloqueando no piloto.** Com a contagem explicada, `acao_waf = "NONE"` devolve às regras a ação de bloqueio.
4. **Réplica do security group.** Ela só acrescenta permissão, então o risco é baixo. Depois, retire as regras abertas dos grupos da aplicação e ligue a auditoria.
5. **Próximas OUs,** uma por vez, com o mesmo roteiro.

O Network Firewall segue uma trilha separada, porque muda rotas. Comece com regras de alerta, em uma VPC de não produção. A lista de domínios do exemplo já bloqueia, então ela é o ponto de chegada: monte-a a partir do que os alertas mostrarem.

Vale manter um piloto permanente, com política e primário próprios. Uma linha errada no primário de produção chega a todas as contas. A mesma força que corrige tudo também quebra tudo.

## Dois donos para o mesmo recurso

O time declara o load balancer no Terraform dele, com a lista de security groups. O Firewall Manager acrescenta a réplica. No próximo plano, depois que o Terraform lê o estado real, aparece isto (trecho):

```text
  # aws_lb.loja will be updated in-place
      ~ security_groups = [
          - "sg-0fff1111aaaa2222b",
            # (1 unchanged element hidden)
        ]
```

O `apply` do time tira a réplica, o Firewall Manager a devolve, e os dois ficam nisso. A documentação recomenda configurações que não disputem o mesmo recurso. No lado da aplicação, isso significa abrir mão desse atributo:

```hcl
resource "aws_lb" "loja" {
  name               = "loja"
  load_balancer_type = "application"
  security_groups    = [aws_security_group.loja.id]
  subnets            = var.subnets_publicas
  tags               = { borda = "cloudflare" }

  lifecycle {
    ignore_changes = [security_groups]
  }
}
```

O preço é que o Terraform também deixa de notar outras mudanças nessa lista. Quem passa a notar é a política de auditoria, mais um motivo para não pular essa parte. No WAF, o modo que aproveita a web ACL existente ajuda pelo mesmo motivo: a associação continua sendo do time.

No lado da administração, dois campos pedem uma segunda leitura no pull request. `exclude_resource_tags` inverte o sentido das tags: no plano é uma linha discreta, `false -> true`, e a política passa a valer para todos os recursos, menos os marcados. E `delete_all_policy_resources` vem ligado por padrão no [provider](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/fms_policy): apagar a política pede também a limpeza do que ela criou.

## Exceção e emergência

**Exceção** sem prazo vira regra. Eu registraria cada uma com dono, motivo e data, e abriria o acesso em um security group separado e estreito. Tirar a tag do load balancer resolve o pedido, mas remove as duas camadas de uma vez.

**Emergência** precisa de um caminho combinado. Com `revertManualSecurityGroupChanges`, a edição feita na réplica às três da manhã é desfeita. Quem está de plantão precisa saber que a mudança acontece no primário, na conta administradora, e ter acesso a ela. Um detalhe útil para esse momento: apagar todas as regras do primário não fecha as réplicas. Elas ficam na última versão que tinha regras.

**Se a Cloudflare parar,** a origem fechada fica inacessível por qualquer outro caminho. Isso é o resultado esperado do desenho, e a decisão de abrir uma alternativa deve ser tomada antes do incidente.

**Sair do escopo engana.** A [regra geral](https://docs.aws.amazon.com/waf/latest/developerguide/policy-scope.html) é que o recurso que perde a tag mantém a proteção, mas o Firewall Manager deixa de cuidar dele. Para web ACLs, a documentação tem trechos que divergem sobre a associação ser desfeita. Teste a saída com um recurso do piloto antes de contar com um dos dois comportamentos.

## Quanto custa e quando não usar

O [preço de tabela](https://aws.amazon.com/firewall-manager/pricing/) é de US$ 100 por política, por Região, ao mês. As três políticas do exemplo, em duas Regiões, somam US$ 600. A auditoria de conteúdo é mais uma. Entram à parte as regras e os registros do AWS Config, as web ACLs e os endpoints do Network Firewall, que no modelo distribuído se multiplicam por VPC e por zona. Para quem assina o Shield Advanced, a página informa que as políticas de WAF e de Shield estão incluídas.

Com duas ou três contas e um time só, um módulo de Terraform e uma regra do AWS Config resolvem por menos. O Firewall Manager começa a compensar quando ninguém consegue mais listar de cabeça todos os load balancers.

A AWS também tem o [Network Security Manager](https://aws.amazon.com/network-security-manager/), mais novo, com rascunho e rollback de políticas. Ele cobre WAF e Shield Advanced. Como este desenho depende também de security groups e Network Firewall, a escolha aqui é o Firewall Manager.

## Como provar que fechou

O painel de conformidade diz que a configuração está no lugar. A pergunta original pede um teste de fora:

```bash
# Direto na origem: deve falhar ou receber 403
curl -sS -o /dev/null -w '%{http_code}\n' --max-time 10 \
  --connect-to loja.example.com:443:loja-123456.sa-east-1.elb.amazonaws.com:443 \
  https://loja.example.com/

# Pela Cloudflare: deve responder normalmente
curl -sS -o /dev/null -w '%{http_code}\n' https://loja.example.com/
```

O primeiro comando mantém o nome do site no TLS e no cabeçalho `Host`, mas conecta no load balancer. Com o security group fechado, o resultado é tempo esgotado. Com apenas o WAF, é `403`. Rode-o de uma rede comum, fora da Cloudflare, para cada load balancer público da lista, e deixe-o agendado. A correção automática não é instantânea: para interfaces de EC2, a documentação fala em até [seis horas](https://docs.aws.amazon.com/waf/latest/developerguide/security-group-policies.html) para uma mudança ser detectada.

Ele não cobre o segundo ponto cego. Para isso, aponte um registro de uma zona de teste para o mesmo load balancer, acesse por ela, sem o token, e espere `403`.

## O que foi testado

- **Terraform:** `fmt`, `validate` e `plan` na versão 1.17.3, com os providers AWS 6.75.0 e HTTP 3.6.3 e credenciais falsas.
- **Lista da Cloudflare:** o `check` passou contra a API pública em 25/12/2026 e avisou quando removi uma faixa da cópia local.
- **Disputa pelo security group:** `plan` com um state montado à mão. Sem `ignore_changes`, o Terraform remove a réplica; com ele, a remoção sai do plano.
- **Inversão das tags:** `plan` com state montado, trocando `exclude_resource_tags`. A política é alterada no lugar, embora a documentação do provider fale em recriação.
- **JSON das políticas:** comparei os campos com os [exemplos da API](https://docs.aws.amazon.com/fms/2018-01-01/APIReference/API_SecurityServicePolicyData.html). O provider trata `managed_service_data` como texto, então um plano verde não prova que o Firewall Manager aceita o conteúdo.

O código deste post não foi aplicado em uma conta AWS. O comportamento do Firewall Manager descrito aqui vem da documentação. Faça o primeiro `apply` com a correção desligada.

## O que eu levaria para o próximo projeto

- **Perguntar o que o verde significa.** Réplica associada, web ACL presente e firewall criado são três coisas diferentes de origem fechada.
- **Contar antes de bloquear.** O WAF mostra quem depende do acesso direto. O security group só recusa.
- **Tratar o IP como primeiro filtro.** A prova de que passou pela sua zona vem do token ou do certificado.
- **Dar um dono a cada atributo.** Dois automatismos corrigindo o mesmo campo nunca terminam.
- **Manter um piloto permanente.** O alcance da política é o alcance do erro.
- **Testar de fora.** Um `curl` direto na origem vale mais que o painel.
