---
title: 'Transit Gateway: exceções entre ambientes que não abrem a rede inteira'
description: >-
  Duas exceções na tabela do ambiente liberam quatro caminhos. Como dar uma
  tabela própria a quem precisa atravessar a fronteira e conferir o alcance
  no plano, antes do apply.
author: Caio Barbieri
category: Redes e governança AWS
tags:
  - AWS
  - Transit Gateway
  - Segmentação
  - Terraform
  - Redes
date: '2027-01-11'
published: true
coverImage: /images/posts/tgw-excecoes/capa.webp
---
O pedido parece pequeno: os runners de deploy, que vivem em `nonprod`, precisam alcançar as instâncias de pagamentos em `prod`. No Transit Gateway, os dois ambientes têm tabelas separadas e bloqueiam qualquer destino privado. Duas rotas resolvem, uma em cada tabela.

Na semana seguinte vem outro pedido igual. Relatórios, em `nonprod`, precisa consultar faturamento, em `prod`. Mais duas rotas. A essa altura, relatórios também alcança pagamentos, os runners alcançam faturamento, e ninguém pediu nenhuma das duas coisas.

Este post mostra por que isso acontece, qual desenho usei no exemplo e como listar quem fala com quem a partir do plano do Terraform.

O exemplo é sintético: contas, IDs e endereços são fictícios. Ele continua o hub montado em [Como anexar uma VPC ao Transit Gateway compartilhado](/blog/spoke-transit-gateway-contrato-entre-contas.pt).

## Associar e propagar são coisas diferentes

As duas operações ligam um attachment a uma tabela, e a confusão entre elas está por trás de boa parte dos erros de segmentação.

- **Associação** define qual tabela o Transit Gateway consulta para o tráfego que **sai** daquele attachment. Cada attachment [tem no máximo uma](https://docs.aws.amazon.com/vpc/latest/tgw/how-transit-gateways-work.html).
- **Propagação** instala as rotas daquele attachment em uma tabela, para que os associados a ela consigam **chegar** até ele. Pode ser feita em várias tabelas, e não há filtro: numa VPC, entram todos os blocos CIDR.

A tabela, portanto, responde "para onde podem ir os attachments associados a mim?". Ela não sabe distinguir um associado do outro. Tudo o que você põe nela vale para todos.

O hub da série tem três tabelas:

| Tabela | Quem está associado | Rotas |
| --- | --- | --- |
| `rt-prod` | Spokes de produção | `0.0.0.0/0` para o egress; blackhole para as três faixas privadas |
| `rt-nonprod` | Spokes de não produção | As mesmas |
| `rt-retorno` | VPC de egress | Propagadas por todos os spokes |

Os blackholes cobrem `10.0.0.0/8`, `172.16.0.0/12` e `192.168.0.0/16`. Eles bloqueiam também a conversa entre spokes do mesmo ambiente e fecham o [desvio pelo NAT](/blog/hub-and-spoke-aws-caminho-do-trafego.pt), em que o tráfego privado seguia a rota padrão e voltava pelo egress.

Uma rota `/20` abre passagem no meio desse bloqueio porque a mais específica vence. É isso que torna a exceção possível, e fácil demais.

## A exceção na tabela do ambiente

Os spokes deste post:

| Spoke | CIDR | Ambiente |
| --- | --- | --- |
| `pagamentos-prod` | `10.0.16.0/20` | prod |
| `faturamento-prod` | `10.1.0.0/16` | prod |
| `runners-nonprod` | `10.4.16.0/20` | nonprod |
| `relatorios-nonprod` | `10.4.32.0/20` | nonprod |
| `site-nonprod` | `10.4.48.0/20` | nonprod |

A solução direta para o primeiro pedido é propagar pagamentos em `rt-nonprod` e os runners em `rt-prod`, ou criar as rotas estáticas equivalentes. O resultado calculado foi este:

```text
nos dois sentidos  pagamentos-prod <-> runners-nonprod
so ida             faturamento-prod -> runners-nonprod
so ida             relatorios-nonprod -> pagamentos-prod
so ida             site-nonprod -> pagamentos-prod
```

A primeira linha é o que foi pedido. As outras três são caminhos de mão única: o pacote chega, mas a resposta cai no blackhole da outra tabela. Uma conexão TCP não se completa assim, e um teste com `curl` diria que está tudo isolado. O pacote, porém, foi entregue. Para um serviço que age ao receber um datagrama UDP, isso basta.

Com o segundo pedido, as metades se encontram:

```text
nos dois sentidos  faturamento-prod <-> relatorios-nonprod
nos dois sentidos  faturamento-prod <-> runners-nonprod
nos dois sentidos  pagamentos-prod <-> relatorios-nonprod
nos dois sentidos  pagamentos-prod <-> runners-nonprod
so ida             site-nonprod -> faturamento-prod
so ida             site-nonprod -> pagamentos-prod
```

Foram dois pares aprovados e quatro abertos. A regra é multiplicação: com três spokes de cada lado, três exceções independentes viram nove pares. Cada revisão isolada parece correta, porque o diff só mostra as duas rotas novas.

## Quatro formas de atender o pedido

| Opção | O que abre | Custo |
| --- | --- | --- |
| Rotas nas tabelas dos ambientes | O produto de todas as exceções | Nenhum recurso novo; o alcance cresce sem aparecer no diff |
| Tabela própria para quem tem exceção | Só os pares declarados | Uma tabela por spoke envolvido e uma troca de associação |
| Tabela própria para todos os spokes | Só os pares declarados | Mais tabelas desde o início, sem troca de associação depois |
| PrivateLink | Um serviço, sem rota entre as redes | Endpoint, load balancer e a cobrança de ambos |

Se o pedido for "preciso chamar a API X", começo pelo [PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html). O consumidor cria um endpoint na própria VPC e nenhuma rota atravessa a fronteira. Os runners são outro caso: precisam chegar a várias instâncias, que mudam com o tempo. Aí a rota faz sentido.

Escolhi a segunda opção. Um spoke comum continua na tabela do ambiente, que nunca recebe exceção. Quem participa de uma sai dela e ganha uma tabela só sua, com os mesmos bloqueios e as rotas dos pares declarados.

O limite prático é a quantidade. A [cota padrão](https://docs.aws.amazon.com/vpc/latest/tgw/transit-gateway-quotas.html) é de 20 tabelas por Transit Gateway, ajustável. Com três já usadas pelo hub, cabem oito pares sem spokes em comum. Se eu chegasse perto disso, trataria como sinal de que falta um segmento, e não de que falta cota.

## As exceções viram dados

Cada exceção tem os dois lados, um motivo e um prazo. Este código fica na conta de rede. As variáveis `transit_gateway_id` e `tgw_route_table_ids` já existem no módulo do post anterior:

```hcl
variable "egress_attachment_id" {
  type = string
}

variable "excecoes" {
  description = "Pares de spokes que podem conversar, com motivo e prazo."
  type = map(object({
    entre  = set(string)
    motivo = string
    expira = string
  }))
  default = {}

  validation {
    condition = alltrue([
      for e in values(var.excecoes) :
      length(e.entre) == 2 && can(timeadd(e.expira, "0s"))
    ])
    error_message = "Cada excecao liga exatamente dois spokes e expira em uma data RFC 3339."
  }
}
```

Os dois pedidos do exemplo ficam assim:

```hcl
excecoes = {
  "deploy-pagamentos" = {
    entre  = ["runners-nonprod", "pagamentos-prod"]
    motivo = "Deploy nas instancias de pagamentos ate a troca do pipeline"
    expira = "2027-03-31T00:00:00Z"
  }
  "relatorio-faturamento" = {
    entre  = ["relatorios-nonprod", "faturamento-prod"]
    motivo = "Validacao do novo relatorio com dados mascarados"
    expira = "2027-02-28T00:00:00Z"
  }
}
```

Os `locals` transformam cada par em duas rotas. A lista de spokes é a mesma do post anterior, repetida aqui com os cinco do exemplo:

```hcl
locals {
  espaco_privado = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"]

  spokes = {
    "pagamentos-prod"    = { attachment_id = "tgw-attach-0aaaa1111bbbb2222", vpc_cidr = "10.0.16.0/20", segmento = "prod" }
    "faturamento-prod"   = { attachment_id = "tgw-attach-0bbbb1111cccc2222", vpc_cidr = "10.1.0.0/16", segmento = "prod" }
    "runners-nonprod"    = { attachment_id = "tgw-attach-0cccc1111dddd2222", vpc_cidr = "10.4.16.0/20", segmento = "nonprod" }
    "relatorios-nonprod" = { attachment_id = "tgw-attach-0dddd1111eeee2222", vpc_cidr = "10.4.32.0/20", segmento = "nonprod" }
    "site-nonprod"       = { attachment_id = "tgw-attach-0eeee1111ffff2222", vpc_cidr = "10.4.48.0/20", segmento = "nonprod" }
  }

  # Quem participa de uma excecao sai da tabela do segmento e ganha a sua.
  com_excecao = toset(flatten([for e in values(var.excecoes) : tolist(e.entre)]))

  # Cada excecao vira duas rotas: a ida na tabela de um, a volta na do outro.
  rotas_excecao = merge([
    for e in values(var.excecoes) : {
      for origem in e.entre : "${origem}/${one(setsubtract(e.entre, [origem]))}" => {
        origem  = origem
        destino = one(setsubtract(e.entre, [origem]))
      }
    }
  ]...)

  bloqueios_excecao = {
    for par in setproduct(local.com_excecao, local.espaco_privado) :
    "${par[0]}/${par[1]}" => { spoke = par[0], cidr = par[1] }
  }
}
```

E os recursos:

```hcl
resource "aws_ec2_transit_gateway_route_table" "excecao" {
  for_each = local.com_excecao

  transit_gateway_id = var.transit_gateway_id
  tags               = { Name = "rt-excecao-${each.key}" }
}

resource "aws_ec2_transit_gateway_route" "excecao_saida" {
  for_each = local.com_excecao

  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.excecao[each.key].id
  destination_cidr_block         = "0.0.0.0/0"
  transit_gateway_attachment_id  = var.egress_attachment_id
}

resource "aws_ec2_transit_gateway_route" "excecao_bloqueio" {
  for_each = local.bloqueios_excecao

  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.excecao[each.value.spoke].id
  destination_cidr_block         = each.value.cidr
  blackhole                      = true
}

resource "aws_ec2_transit_gateway_route" "excecao" {
  for_each = local.rotas_excecao

  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.excecao[each.value.origem].id
  destination_cidr_block         = local.spokes[each.value.destino].vpc_cidr
  transit_gateway_attachment_id  = local.spokes[each.value.destino].attachment_id
}

# Substitui a associacao do modulo anterior.
resource "aws_ec2_transit_gateway_route_table_association" "spoke" {
  for_each = local.spokes

  transit_gateway_attachment_id = each.value.attachment_id
  transit_gateway_route_table_id = (
    contains(local.com_excecao, each.key)
    ? aws_ec2_transit_gateway_route_table.excecao[each.key].id
    : var.tgw_route_table_ids[each.value.segmento]
  )

  # A tabela nova precisa estar completa antes de receber o spoke.
  depends_on = [
    aws_ec2_transit_gateway_route.excecao_saida,
    aws_ec2_transit_gateway_route.excecao_bloqueio,
    aws_ec2_transit_gateway_route.excecao,
  ]
}

check "prazo_das_excecoes" {
  assert {
    condition = alltrue([
      for e in values(var.excecoes) : timecmp(plantimestamp(), e.expira) < 0
    ])
    error_message = "Ha excecao vencida. Remova a entrada ou renove o prazo com nova aprovacao."
  }
}
```

Três escolhas aqui merecem explicação.

**Rota estática em vez de propagação.** A propagação leva todos os blocos da VPC, inclusive um secundário que alguém associe daqui a seis meses. Na rota estática, o endereço liberado está no código. O preço é que, se a VPC crescer, a exceção não acompanha sozinha. Para uma exceção, prefiro assim.

**A propagação em `rt-retorno` não muda.** Ela serve à volta do tráfego de internet e continua valendo para o spoke que trocou de tabela. O aceite do attachment também segue como estava.

**O prazo avisa, mas não bloqueia.** Um bloco `check` gera um aviso no plano e deixa o `apply` seguir. Se a exceção vencida derrubasse o plano, uma correção urgente em outro spoke ficaria presa por causa dela. O aviso só funciona se alguém o lê, então vale um job agendado que rode o plano e transforme esse aviso em tarefa para o dono da exceção.

## O alcance aparece no plano

Ler o diff das rotas não mostra o alcance. Para isso, o módulo publica um resumo com nomes em vez de IDs:

```hcl
output "malha" {
  value = {
    spokes = {
      for nome, s in local.spokes : nome => {
        cidr   = s.vpc_cidr
        tabela = contains(local.com_excecao, nome) ? "excecao-${nome}" : s.segmento
      }
    }
    tabelas = merge(
      { for t in ["prod", "nonprod"] : t => concat(
        [{ cidr = "0.0.0.0/0", alvo = "egress" }],
        [for c in local.espaco_privado : { cidr = c, alvo = "blackhole" }],
      ) },
      { for nome in local.com_excecao : "excecao-${nome}" => concat(
        [{ cidr = "0.0.0.0/0", alvo = "egress" }],
        [for c in local.espaco_privado : { cidr = c, alvo = "blackhole" }],
        [for r in values(local.rotas_excecao) : { cidr = local.spokes[r.destino].vpc_cidr, alvo = r.destino } if r.origem == nome],
      ) },
    )
  }
}
```

Nenhum valor depende de um ID que só existirá depois do `apply`, então o resumo já sai completo no plano. O script calcula a rota mais específica nos dois sentidos, para cada par:

```python
import json
import sys
from ipaddress import ip_network
from itertools import combinations


def alvo(tabela, destino):
    """A rota mais especifica que contem o destino decide."""
    rotas = [r for r in tabela if destino.subnet_of(ip_network(r["cidr"]))]
    if not rotas:
        return "sem rota"
    return max(rotas, key=lambda r: ip_network(r["cidr"]).prefixlen)["alvo"]


def alcance(malha):
    spokes, tabelas = malha["spokes"], malha["tabelas"]

    def envia(origem, destino):
        return alvo(tabelas[spokes[origem]["tabela"]], ip_network(spokes[destino]["cidr"]))

    for a, b in combinations(sorted(spokes), 2):
        ida, volta = envia(a, b), envia(b, a)
        if ida == b and volta == a:
            yield f"nos dois sentidos  {a} <-> {b}"
        elif ida == b:
            yield f"so ida             {a} -> {b}"
        elif volta == a:
            yield f"so ida             {b} -> {a}"
        for origem, destino, resultado in ((a, b, ida), (b, a, volta)):
            if resultado == "egress":
                yield f"desvio pelo NAT    {origem} -> {destino}"


if __name__ == "__main__":
    plano = json.load(sys.stdin)
    malha = plano["planned_values"]["outputs"]["malha"]["value"]
    print("\n".join(sorted(alcance(malha))) or "nenhum par de spokes conversa")
```

```bash
terraform plan -out tfplan
terraform show -json tfplan | python3 alcance.py
```

Com as duas exceções declaradas, a saída foi:

```text
nos dois sentidos  faturamento-prod <-> relatorios-nonprod
nos dois sentidos  pagamentos-prod <-> runners-nonprod
```

Dois pedidos, dois pares, nenhum caminho de mão única. Publicar essa lista no pull request dá ao revisor algo que ele consegue aprovar sem calcular rotas de cabeça.

O script tem limites. Ele lê o que o código declara, não o que existe na conta: uma rota criada pelo console passa despercebida, e as tabelas `prod` e `nonprod` entram no resumo pelo desenho, sem consulta. Também não trata uma rota mais específica que cubra só um pedaço da VPC de destino. Para conferir o estado real, consulte cada tabela depois do `apply`:

```bash
aws ec2 search-transit-gateway-routes --profile rede-leitura --region sa-east-1 \
  --transit-gateway-route-table-id tgw-rtb-0aaaa1111bbbb2222 \
  --filters Name=type,Values=static,propagated \
  --query 'Routes[].{cidr:DestinationCidrBlock,estado:State,tipo:Type}'
```

## A troca de tabela interrompe o spoke

Montei um estado local com os cinco spokes nas tabelas dos ambientes e acrescentei a primeira exceção. O plano com o provider AWS 6.75.0:

```text
  # aws_ec2_transit_gateway_route_table_association.spoke["pagamentos-prod"] must be replaced
      ~ transit_gateway_route_table_id = "tgw-rtb-0aaaa1111bbbb2222" -> (known after apply) # forces replacement
  # aws_ec2_transit_gateway_route_table_association.spoke["runners-nonprod"] must be replaced
...
Plan: 14 to add, 0 to change, 2 to destroy.
```

Como um attachment só aceita uma associação, `create_before_destroy` não ajuda. O Terraform desfaz a antiga e cria a nova. Entre uma e outra, o Transit Gateway não tem tabela para decidir o destino do que sai daquele spoke, e isso inclui o tráfego de internet. O `depends_on` garante que a tabela nova já esteja completa, mas não elimina o intervalo. Não medi quanto ele dura.

Pagamentos é produção. Então a exceção entra em janela de mudança, com um teste de saída preparado para os dois spokes. Remover a exceção passa pela mesma troca, no sentido contrário. Se isso acontecer com frequência no seu ambiente, dar uma tabela a cada spoke desde o início sai mais barato.

## A rota só abre o caminho

Com a rota no lugar, todas as portas dos runners enxergam todas as portas de pagamentos até onde a camada seguinte deixar. A exceção de rede só fica completa com a regra no security group de destino, restrita à porta do deploy e ao bloco `10.4.16.0/20`.

O Transit Gateway também aceita [referência entre security groups](https://docs.aws.amazon.com/vpc/latest/tgw/tgw-vpc-attachments.html) de VPCs diferentes, desde que a opção esteja ligada nele e nos dois attachments. Ela vale só para regras de entrada. É melhor que o CIDR quando a VPC de origem hospeda outras coisas além dos runners.

## Quando a exceção virou um segmento

Se cinco spokes pedem o mesmo destino, como um repositório de artefatos ou um servidor de logs, o que existe ali é um serviço compartilhado. Ele merece um segmento próprio, com tabela para onde todos propagam e rota de ida em `rt-prod` e `rt-nonprod`.

Esse segmento não faz os ambientes conversarem entre si, porque o Transit Gateway não encadeia as rotas. Mas uma máquina comprometida ali alcança os dois lados. Só coloco nele o que eu aceitaria defender como produção.

## O que foi testado

- **Terraform:** `fmt`, `validate` e `plan` na versão 1.17.3, com o provider AWS 6.75.0, sem exceções, com uma e com duas. Também uma exceção vencida, que gerou o aviso, e uma com um spoke só, que foi recusada.
- **Alcance:** o script rodou sobre o plano com as duas exceções. As saídas do desenho com tabela compartilhada vêm do mesmo cálculo, com as rotas movidas para as tabelas dos ambientes. Sem os blackholes, ele acusou o desvio pelo NAT.
- **Troca de associação:** `plan` com estado local montado para o teste.

Nada foi aplicado em uma conta AWS e nenhum pacote trafegou. As regras de rota mais específica e de associação única vêm da documentação.

## O que eu levaria para o próximo projeto

- **Nunca pôr exceção na tabela do ambiente.** Ela vale para todos os associados e se multiplica com a próxima.
- **Testar a ida, não só a conexão.** Um `curl` que falha não prova que o pacote deixou de chegar.
- **Pedir motivo e prazo no próprio código.** Sem prazo, a exceção vira parte do desenho.
- **Revisar o alcance, e não as rotas.** A lista de pares cabe em um comentário de pull request.
- **Tratar a troca de associação como mudança em produção.** O spoke inteiro para, não só o caminho novo.
- **Contar as exceções.** Muitas para o mesmo destino pedem um segmento.

Boa parte desta série foi verificada sem uma conta AWS, com planos, estados montados à mão e providers simulados. O que esse tipo de teste prova, e o que ele deixa passar, é assunto para um próximo post.
