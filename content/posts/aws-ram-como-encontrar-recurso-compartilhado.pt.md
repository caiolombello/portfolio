---
title: 'Compartilhei o recurso via RAM. Como a outra conta o encontra?'
description: >-
  O AWS RAM dá acesso ao recurso, mas não entrega o ID a quem vai usá-lo. Veja
  como usar o nome do compartilhamento como contrato e buscar pool do IPAM e
  Transit Gateway no Terraform sem copiar IDs.
author: Caio Barbieri
category: Redes e governança AWS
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
A conta de rede compartilhou o Transit Gateway e o pool do IPAM. O `apply` terminou sem erro, e o console do RAM mostra tudo associado. Na conta de produção, o módulo da VPC `pagamentos-prod` continua parado em duas variáveis obrigatórias: `ipam_pool_id` e `transit_gateway_id`. Alguém abre o console da outra conta, copia os dois IDs e cola no `tfvars`.

Funciona. Na décima conta, são vinte IDs colados à mão, e nenhum deles diz de onde veio.

Os dois últimos posts da série deixaram essa pergunta aberta. No [post sobre o IPAM](/blog/ipam-multi-account-hierarquia-de-pools.pt), o ID do pool chegava por variável. No [post sobre o contrato do spoke](/blog/spoke-transit-gateway-contrato-entre-contas.pt), o do TGW também. Este post troca as duas variáveis por uma busca.

O exemplo é sintético: contas, IDs e endereços são fictícios.

## O que o RAM entrega, e o que ele não entrega

O AWS RAM resolve permissão. Depois do compartilhamento, a conta consumidora pode [ver o recurso no console e nas APIs do serviço de origem](https://docs.aws.amazon.com/ram/latest/userguide/what-is.html). O que ele não faz é dizer ao seu código qual dos recursos visíveis é o certo.

Antes de procurar, o compartilhamento precisa ter chegado. Dentro da organização, isso depende de uma configuração:

| Situação | O que acontece na conta consumidora |
| --- | --- |
| Mesma organização, com o compartilhamento do RAM habilitado | [Acesso automático, sem convite](https://docs.aws.amazon.com/ram/latest/userguide/working-with-shared-invitations.html) |
| Mesma organização, sem essa opção | A conta é [tratada como uma conta avulsa](https://docs.aws.amazon.com/ram/latest/userguide/tshoot-shared-org-no-invite.html): recebe convite e precisa aceitar |
| Compartilhamento sem principal | Nada. Nenhuma conta foi indicada |

A primeira linha explica uma dúvida comum: o convite que nunca chega. Com a opção ligada, ele não chega mesmo, e o recurso `aws_ram_resource_share_accepter` [não é necessário](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/ram_resource_share_accepter). A opção precisa ser ligada [pelo próprio RAM](https://docs.aws.amazon.com/ram/latest/userguide/getting-started-sharing.html), na conta de gerenciamento. Habilitar o acesso confiável só pelo AWS Organizations não cria a role de que o RAM precisa.

## O que a busca precisa garantir

1. **Nenhum ID copiado.** A conta consumidora conhece um nome e o ID da conta de rede, e só.
2. **Resultado único ou erro.** Encontrar dois pools e escolher um em silêncio é pior do que não encontrar.
3. **Dono conferido.** O recurso tem que vir da conta de rede, não de qualquer conta que compartilhe algo parecido.
4. **Sem acesso ao state da outra conta.** A regra é a mesma do post anterior.
5. **Mudança visível.** Se o recurso por trás do nome mudar, isso precisa aparecer antes do `apply`.

## Quatro formas de encontrar o recurso

**A. ID por variável.** É a forma mais simples e a mais estável: o valor só muda quando alguém edita o arquivo. Com uma ou duas contas, eu ficaria com ela. O problema é a escala, e um ID colado não prova que aponta para o ambiente certo.

**B. Filtro na API do serviço.** Os data sources `aws_vpc_ipam_pool` e `aws_ec2_transit_gateway` aceitam filtros, e o instinto é filtrar por tag. Só que as tags do EC2 ficam [disponíveis apenas na conta que as criou](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/Using_Tags.html); a exceção documentada são as imagens. A tag `ambiente = "prod"` que a conta de rede colocou no pool não serve de filtro na conta de produção. Em um projeto que acompanhei, o código consumidor usava o data source do pool com um ID fixo, e um comentário ao lado dizia que os filtros não funcionavam bem com pools compartilhados. Não reproduzi esse comportamento. Filtrar por `description` seria uma alternativa, mas não encontrei na documentação a garantia de que outra conta enxerga esse campo.

**C. Nome do compartilhamento no RAM.** A conta consumidora pergunta ao RAM o que recebeu de outras contas, filtra pelo nome e lê os ARNs que vieram dentro. O nome, o dono e a lista de recursos fazem parte da resposta da API.

**D. Parâmetro no SSM Parameter Store.** A conta de rede grava os IDs em um parâmetro e compartilha o parâmetro, também pelo RAM. Isso exige o [tier avançado, e a leitura precisa do ARN completo](https://docs.aws.amazon.com/systems-manager/latest/userguide/parameter-store-shared-parameters.html). Cada parâmetro avançado custa [US$ 0,05 por mês, mais as chamadas de API](https://aws.amazon.com/systems-manager/pricing/).

| | A. Variável | B. Filtro | C. Nome no RAM | D. SSM |
| --- | --- | --- | --- | --- |
| Dispensa copiar ID | Não | Sim | Sim | Sim |
| Confere o dono | Não | Pelo ARN | Sim | Pelo ARN |
| Leva dados além do ID | Não | Não | Não | Sim |
| Recurso extra para manter | Nenhum | Nenhum | Nenhum | Parâmetro |

Fiquei com C. O compartilhamento já existe, porque sem ele não haveria acesso, e o nome dele passa a ser o contrato. Eu iria para D quando a conta consumidora precisasse de algo que não é um recurso compartilhado, como o CIDR do ambiente ou uma lista de resolvers DNS.

## Parte 1: um compartilhamento por ambiente

A escolha tem uma consequência no lado da rede. No post do IPAM, um único compartilhamento, `ipam-pools-ambiente`, levava os seis pools de ambiente para uma única OU. Para esta busca, ele não serve: a resposta seria uma lista com seis ARNs, e [o ARN de um pool](https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazonec2.html#amazonec2-resources-for-iam-policies) não informa ambiente nem região.

A divisão passa a ser por ambiente. Cada compartilhamento leva um pool e o TGW para a OU daquele ambiente:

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
  region = "sa-east-1" # região do TGW e região home do IPAM
}

variable "segmentos" {
  type = map(object({
    ou_arn              = string
    ipam_pool_arn       = string
    transit_gateway_arn = string
  }))
  description = "Um item por ambiente: quem recebe e o que recebe"

  validation {
    condition = alltrue([
      for s in values(var.segmentos) :
      can(regex("^arn:aws:organizations::[0-9]{12}:ou/", s.ou_arn))
    ])
    error_message = "Cada segmento precisa do ARN de uma OU. Sem principal, ninguem recebe o compartilhamento."
  }
}

locals {
  recursos = merge([
    for nome, s in var.segmentos : {
      "${nome}/ipam-pool"       = { segmento = nome, arn = s.ipam_pool_arn }
      "${nome}/transit-gateway" = { segmento = nome, arn = s.transit_gateway_arn }
    }
  ]...)
}

# O nome é a interface: a conta consumidora procura por ele.
resource "aws_ram_resource_share" "segmento" {
  for_each = var.segmentos

  name                      = "rede-sa-east-1-${each.key}"
  allow_external_principals = false
}

resource "aws_ram_resource_association" "segmento" {
  for_each = local.recursos

  resource_share_arn = aws_ram_resource_share.segmento[each.value.segmento].arn
  resource_arn       = each.value.arn
}

# A OU entra por último, quando o compartilhamento já está completo.
resource "aws_ram_principal_association" "segmento" {
  for_each = var.segmentos

  resource_share_arn = aws_ram_resource_share.segmento[each.key].arn
  principal          = each.value.ou_arn

  depends_on = [aws_ram_resource_association.segmento]
}
```

O TGW aparece nos dois compartilhamentos, e isso é permitido: o RAM [combina as permissões dos compartilhamentos](https://docs.aws.amazon.com/ram/latest/userguide/getting-started-terms-and-concepts.html) que incluem o recurso. A divisão também corrige uma simplificação daquele post. Agora a OU de produção recebe só o pool de produção.

O `depends_on` na associação da OU evita uma janela ruim. Sem ele, a conta consumidora poderia enxergar o compartilhamento com o TGW dentro e o pool ainda a caminho.

Quem já tem o compartilhamento antigo pode criar os novos ao lado dele, migrar as contas e só então removê-lo. Até a remoção, a OU antiga continua com acesso aos seis pools.

## Parte 2: a busca na conta consumidora

O arquivo `descoberta.tf` entra no módulo do spoke:

```hcl
variable "conta_rede_id" {
  type        = string
  description = "ID da conta de rede, dona do TGW e do IPAM"

  validation {
    condition     = can(regex("^[0-9]{12}$", var.conta_rede_id))
    error_message = "Informe os 12 digitos do ID da conta de rede."
  }
}

data "aws_ram_resource_share" "rede" {
  name                  = "rede-sa-east-1-prod"
  resource_owner        = "OTHER-ACCOUNTS"
  resource_share_status = "ACTIVE"

  lifecycle {
    postcondition {
      condition     = self.owning_account_id == var.conta_rede_id
      error_message = "O compartilhamento existe, mas nao pertence a conta de rede."
    }

    postcondition {
      condition     = length([for a in self.resource_arns : a if strcontains(a, ":ipam-pool/")]) == 1
      error_message = "O contrato pede exatamente um pool do IPAM neste compartilhamento."
    }

    postcondition {
      condition     = length([for a in self.resource_arns : a if strcontains(a, ":transit-gateway/")]) == 1
      error_message = "O contrato pede exatamente um Transit Gateway neste compartilhamento."
    }
  }
}

locals {
  # arn:aws:ec2::<conta>:ipam-pool/<id> e arn:aws:ec2:<regiao>:<conta>:transit-gateway/<id>
  ipam_pool_id = one([
    for a in data.aws_ram_resource_share.rede.resource_arns :
    split("/", a)[1] if strcontains(a, ":ipam-pool/")
  ])

  transit_gateway_id = one([
    for a in data.aws_ram_resource_share.rede.resource_arns :
    split("/", a)[1] if strcontains(a, ":transit-gateway/")
  ])
}
```

No módulo do post anterior, saem as variáveis `ipam_pool_id` e `transit_gateway_id`, e `var.` vira `local.` onde elas eram usadas:

```hcl
resource "aws_vpc" "this" {
  ipv4_ipam_pool_id   = local.ipam_pool_id
  ipv4_netmask_length = 20

  tags = {
    Name     = "pagamentos-prod"
    ambiente = "prod"
  }

  lifecycle {
    prevent_destroy = true
  }
}
```

O `prevent_destroy` é novo, e a próxima seção explica por quê. Os outros detalhes da busca:

- **`OTHER-ACCOUNTS` é o que muda o ponto de vista.** Com `SELF`, o RAM lista o que a própria conta compartilha. É o valor dos exemplos do provider, e na conta consumidora ele não encontra nada.
- **`ACTIVE` ignora o que foi apagado.** Um compartilhamento excluído [continua visível por duas horas](https://docs.aws.amazon.com/ram/latest/userguide/working-with-sharing-delete.html). Sem o filtro, recriar um compartilhamento com o mesmo nome pode fazer a busca encontrar dois.
- **O dono é conferido depois da busca.** Não encontrei na documentação do RAM uma garantia de que nomes sejam únicos. Outra conta da organização pode criar um compartilhamento com o mesmo nome e incluir você como principal. O nome localiza; o ID da conta confirma.
- **A role do pipeline precisa ler o RAM.** O data source chama `ram:GetResourceShares` e `ram:ListResources`. O acesso ao pool ou ao TGW não inclui essas ações.

O ID da conta de rede continua sendo digitado. A diferença é que ele é um valor só, igual para todas as contas e recursos, e não muda quando um pool é recriado.

## Onde essa busca falha

**O ID mudou, e o plano quer recriar a VPC.** Este é o preço de trocar um valor fixo por uma busca. No provider, `ipv4_ipam_pool_id` [força a recriação](https://github.com/hashicorp/terraform-provider-aws/blob/main/internal/service/ec2/vpc_.go) da VPC, e `transit_gateway_id` faz [o mesmo com o attachment](https://github.com/hashicorp/terraform-provider-aws/blob/main/internal/service/ec2/transitgateway_vpc_attachment.go). Se a conta de rede trocar o pool dentro do compartilhamento, o próximo plano de cada spoke mostra isto:

```text
~ ipv4_ipam_pool_id = "ipam-pool-0aaa" -> "ipam-pool-0bbb" # forces replacement
```

Com `prevent_destroy`, o plano para com `Instance cannot be destroyed`. Eu usaria a mesma proteção no attachment. Para a conta de rede, a regra é tratar o conteúdo do compartilhamento como imutável: um pool novo sai com um nome novo, como `rede-sa-east-1-prod-v2`, e as VPCs existentes continuam apontando para o antigo.

**A região errada devolve vazio.** Um compartilhamento do RAM [é regional](https://docs.aws.amazon.com/ram/latest/userguide/working-with-regional-vs-global.html), e a busca só enxerga a região do provider. O pool do IPAM tem uma armadilha a mais: ele só pode ser compartilhado [na região home do IPAM](https://docs.aws.amazon.com/vpc/latest/ipam/share-pool-ipam.html). Uma VPC em `us-east-1` depende de um TGW compartilhado em `us-east-1` e de um pool, o `us-east-1/prod`, compartilhado em `sa-east-1`.

O código da Parte 2 não atende esse caso, porque exige os dois recursos no mesmo compartilhamento. São duas buscas, por exemplo `rede-us-east-1-prod` para o TGW e `ipam-us-east-1-prod` para o pool. O nome indica a região em que a VPC vai nascer. A região da busca é outra coisa: a do pool precisa de `region = "sa-east-1"` no data source, argumento disponível na versão 6 do provider. As duas conferem o dono, e cada uma mantém só a postcondition do recurso que traz. Não simulei essa variação.

**O erro não diz a causa.** Quando nada é encontrado, a mensagem é a mesma para região errada, principal ausente e nome com erro de digitação. A tabela ajuda a separar:

| O que aparece | O que verificar |
| --- | --- |
| `no matching RAM Resource Share found` | Região, nome, OU associada e compartilhamento com o Organizations habilitado |
| `multiple RAM Resource Shares matched` | Filtro `ACTIVE` ausente ou outra conta usando o mesmo nome |
| `AccessDeniedException` em `ram:GetResourceShares` | Permissão da role do pipeline |
| Erro da postcondition do pool ou do TGW | Conteúdo do compartilhamento. As associações podem [levar alguns minutos](https://docs.aws.amazon.com/ram/latest/userguide/getting-started-sharing.html) |

**A busca não confere o conteúdo do pool.** Se a conta de rede colocar o pool de não produção no compartilhamento de produção, todas as condições passam. O nome é uma promessa de quem publica. Quem pega esse erro é a precondition de CIDR do post anterior, que recusa uma VPC fora do bloco do segmento. Só que ela roda na conta de rede, quando a VPC já existe com o CIDR errado. Por isso vale conferir o bloco do pool antes do primeiro `apply`, como mostro na próxima seção.

## Como validei, e o que você deve validar

**O que foi executado.** Os dois módulos passaram por `terraform fmt` e `terraform validate`, no Terraform 1.17.3 e no provider AWS 6.75.0. No lado da rede, um `terraform test` com mocks confirmou as contagens e a recusa de uma OU vazia. No lado do spoke, apontei o endpoint do RAM para um servidor local que simula as respostas da API e rodei `terraform plan` em onze cenários:

| Cenário simulado | Resultado do plano |
| --- | --- |
| Um compartilhamento correto | Encontra os dois IDs |
| Nenhum compartilhamento | Falha: `no matching` |
| Dois com o mesmo nome | Falha: `multiple` |
| Um apagado e um ativo, com o filtro `ACTIVE` | Encontra os dois IDs |
| Um apagado e um ativo, sem o filtro | Falha: `multiple` |
| Compartilhamento de outra conta | Falha na postcondition do dono |
| Sem pool, ou com dois pools | Falha na postcondition do pool, nos dois casos |
| Sem Transit Gateway | Falha na postcondition do TGW |
| Role sem permissão no RAM | Falha: `AccessDeniedException` |
| Pool trocado, com a VPC já no state | Falha no `prevent_destroy` |

Isso prova como o código reage a cada resposta, não que a AWS responde assim. Nada foi aplicado em conta real para este artigo.

**O que confirmar na sua conta.** Antes de mexer no Terraform, rode na conta consumidora, com a mesma role do pipeline:

```bash
aws ram get-resource-shares \
  --region sa-east-1 \
  --resource-owner OTHER-ACCOUNTS \
  --resource-share-status ACTIVE \
  --name rede-sa-east-1-prod \
  --query 'resourceShares[].{nome:name,dono:owningAccountId,arn:resourceShareArn}'

aws ram list-resources \
  --region sa-east-1 \
  --resource-owner OTHER-ACCOUNTS \
  --resource-share-arns <arn-do-compartilhamento> \
  --query 'resources[].{tipo:type,arn:arn,status:status}'
```

O primeiro comando deve devolver um item, com a conta de rede como dona. O segundo, um `ec2:IpamPool` e um `ec2:TransitGateway`. Com o ID do pool em mãos, confira se ele é mesmo o de produção:

```bash
aws ec2 get-ipam-pool-cidrs \
  --region sa-east-1 \
  --ipam-pool-id <id-do-pool>
```

O bloco esperado é `10.0.0.0/14`. A permissão padrão do RAM para pools [permite ver os CIDRs](https://docs.aws.amazon.com/vpc/latest/ipam/share-pool-ipam.html). Todos esses comandos são de leitura.

Vale também o teste negativo: rode a busca por `rede-sa-east-1-prod` em uma conta de não produção. O resultado deve ser vazio. Se vier algo, a OU associada é mais ampla do que você imagina.

## O que eu levaria para o próximo projeto

- **Dê ao compartilhamento um nome que sirva de contrato.** Região e ambiente no nome, um recurso de cada tipo dentro.
- **Confira o dono, não só o nome.** O nome localiza, o ID da conta confirma.
- **Prefira falhar a escolher.** Zero ou dois resultados devem parar o plano.
- **Proteja o que depende do ID.** Uma busca que muda de resultado pode pedir a recriação da VPC.
- **Publique um nome novo quando o recurso mudar.** Trocar o conteúdo atinge todos os consumidores de uma vez.
- **Com uma ou duas contas, use a variável.** A busca se paga quando o número de contas cresce.

Faltam dois assuntos que os posts anteriores prometeram: como incorporar ao IPAM as redes que já existem, e como desenhar a segmentação com associação e propagação quando os ambientes precisam de exceções diferentes.
