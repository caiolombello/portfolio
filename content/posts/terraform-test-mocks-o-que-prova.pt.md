---
title: 'terraform test com mocks: o que um teste verde prova'
description: >-
  Três testes passaram e a rota padrão não ia para lugar nenhum. O que o
  mock_provider verifica, o que ele esconde e qual camada de teste pega cada
  tipo de erro.
author: Caio Barbieri
category: Redes e governança AWS
tags:
  - Terraform
  - Testes
  - AWS
  - Transit Gateway
  - IaC
date: '2027-01-25'
published: true
coverImage: /images/posts/terraform-test-mocks/capa.webp
---
Três testes, três `pass`. O módulo cria as tabelas de um Transit Gateway, associa cada spoke à tabela do seu ambiente e manda o resto do tráfego para a VPC de egress. Rodou em segundos, sem credencial da AWS.

Só que a rota padrão não tinha destino. O tráfego de saída de todos os spokes não iria para lugar nenhum, e o teste não tinha como avisar.

Usei esse tipo de teste nos posts anteriores da série e continuo usando. Este aqui separa o que ele prova do que ele só parece provar, com um módulo pequeno e os erros que consegui passar por ele.

O exemplo é sintético: IDs e endereços são fictícios.

## O que o mock faz de verdade

O `terraform test` executa blocos `run`, cada um com um `plan` ou um `apply`, e confere condições no resultado. O padrão é `apply`. Desde a versão 1.7, `mock_provider` troca o provider por uma imitação que [não chama API nenhuma](https://developer.hashicorp.com/terraform/language/tests/mocking).

Ela conhece o schema do provider: sabe quais atributos existem, os tipos e quais são calculados pela AWS. Para esses últimos, inventa valores:

- texto vira uma sequência aleatória de oito caracteres;
- número vira `0` e booleano vira `false`;
- lista, mapa e conjunto ficam **vazios**.

O último item causou o problema da rota.

## O módulo e o teste que passou

O trecho que interessa procura o attachment do egress por tag e cria uma rota padrão em cada tabela:

```hcl
data "aws_ec2_transit_gateway_vpc_attachments" "egress" {
  filter {
    name   = "tag:papel"
    values = ["egress"]
  }
}

resource "aws_ec2_transit_gateway_route_table" "ambiente" {
  for_each = local.ambientes

  transit_gateway_id = var.transit_gateway_id
  tags               = { Name = "rt-${each.key}" }
}

resource "aws_ec2_transit_gateway_route_table_association" "spoke" {
  for_each = var.spokes

  transit_gateway_attachment_id  = each.value.attachment_id
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.ambiente[each.value.ambiente].id
}

resource "aws_ec2_transit_gateway_route" "padrao" {
  for_each = local.ambientes

  destination_cidr_block         = "0.0.0.0/0"
  transit_gateway_attachment_id  = one(data.aws_ec2_transit_gateway_vpc_attachments.egress.ids)
  transit_gateway_route_table_id = aws_ec2_transit_gateway_route_table.ambiente[each.key].id
}
```

O módulo também cria os blackholes das três faixas privadas em cada tabela e valida o nome do ambiente. O teste cobre as três regras:

```hcl
mock_provider "aws" {}

variables {
  transit_gateway_id = "tgw-0aaa"
  spokes = {
    pagamentos = { ambiente = "prod", attachment_id = "tgw-attach-0aaa" }
    runners    = { ambiente = "nonprod", attachment_id = "tgw-attach-0bbb" }
  }
}

run "cada_spoke_na_sua_tabela" {
  assert {
    condition = (
      aws_ec2_transit_gateway_route_table_association.spoke["pagamentos"].transit_gateway_route_table_id
      == aws_ec2_transit_gateway_route_table.ambiente["prod"].id
    )
    error_message = "pagamentos deveria usar a tabela de prod."
  }
}

run "bloqueia_as_faixas_privadas" {
  command = plan

  assert {
    condition     = length(aws_ec2_transit_gateway_route.bloqueio) == 6
    error_message = "Cada tabela precisa dos tres blackholes."
  }
}

run "recusa_ambiente_desconhecido" {
  command = plan

  variables {
    spokes = {
      errado = { ambiente = "homolog", attachment_id = "tgw-attach-0ccc" }
    }
  }

  expect_failures = [var.spokes]
}
```

São testes úteis. O primeiro pega uma chave trocada, o segundo pega um laço mal montado e o terceiro garante que a validação recusa o que deve. Os três passam:

```text
  run "cada_spoke_na_sua_tabela"... pass
  run "bloqueia_as_faixas_privadas"... pass
  run "recusa_ambiente_desconhecido"... pass
```

Rodei de novo com `-verbose`, que imprime o que foi criado:

```text
# aws_ec2_transit_gateway_route.padrao["prod"]:
resource "aws_ec2_transit_gateway_route" "padrao" {
    destination_cidr_block         = "0.0.0.0/0"
    id                             = "brfmfbx8"
    region                         = "y7nlmixn"
    transit_gateway_route_table_id = "hast3m2t"
}
```

Falta uma linha: `transit_gateway_attachment_id`. O mock devolveu uma lista vazia de attachments, `one([])` virou `null`, e o Terraform trata um argumento `null` como não preenchido.

O problema existe também fora do teste. Em uma conta em que ninguém pôs a tag `papel` no attachment, a busca real também volta vazia. O mock reproduziu, por acaso, o pior caso, e eu não tinha perguntado nada sobre ele.

## A regra foi parar no módulo

Minha primeira tentativa foi um `assert` com `transit_gateway_attachment_id != ""`. Ele **passou**. Para o Terraform, `null` é diferente de texto vazio. Com `!= null`, falhou como deveria.

Mas um teste só protege quem roda o teste. A regra "existe exatamente um egress" vale também em produção, então ela foi para o módulo, como [postcondition](https://developer.hashicorp.com/terraform/language/validate) da busca:

```hcl
data "aws_ec2_transit_gateway_vpc_attachments" "egress" {
  filter {
    name   = "tag:papel"
    values = ["egress"]
  }

  lifecycle {
    postcondition {
      condition     = length(self.ids) == 1
      error_message = "Esperava um attachment com papel=egress, encontrei ${length(self.ids)}."
    }
  }
}
```

Agora o teste original quebra, e isso é bom: ele passa a ter de dizer qual resposta da AWS está supondo. `override_data` faz isso, e um segundo `run` cobre a busca vazia:

```hcl
mock_provider "aws" {
  override_data {
    target = data.aws_ec2_transit_gateway_vpc_attachments.egress
    values = { ids = ["tgw-attach-0eee"] }
  }
}

run "rota_padrao_vai_para_o_egress" {
  assert {
    condition = alltrue([
      for rota in aws_ec2_transit_gateway_route.padrao :
      rota.transit_gateway_attachment_id == "tgw-attach-0eee"
    ])
    error_message = "A rota padrao deve apontar para o egress."
  }
}

run "recusa_egress_ausente" {
  command = plan

  override_data {
    target = data.aws_ec2_transit_gateway_vpc_attachments.egress
    values = { ids = [] }
  }

  expect_failures = [data.aws_ec2_transit_gateway_vpc_attachments.egress]
}
```

## Outros erros que passaram

**Um ID absurdo.** Troquei o ID do Transit Gateway por `"banana"`. Passou. O mock não sabe o que existe na conta, e nesse argumento o provider não confere o formato.

Já um CIDR inválido, `10.0.0.0/88`, foi recusado mesmo com mock. As validações que o provider faz sem consultar a AWS continuam valendo.

**Uma troca que derruba a rede.** Em dois `run` seguidos, mudei `runners` de `nonprod` para `prod` e comparei o ID da associação antes e depois:

```text
A associacao manteve o mesmo ID: 6m5s5543 e 6m5s5543
```

Para o mock, foi uma atualização simples. Com o provider de verdade, trocar a tabela [destrói e recria a associação](/blog/transit-gateway-excecoes-entre-ambientes.pt), e o spoke fica sem rota nesse intervalo. O mock não aplica a regra de "este atributo exige recriação", portanto nenhum teste com ele vai acusar uma substituição.

**Uma mudança que nunca é enviada.** No post sobre [redes existentes no IPAM](/blog/ipam-como-incorporar-redes-existentes.pt), desligar o `auto_import` de um pool terminava com sucesso e não mudava nada, porque o provider 6.75.0 não envia o valor `false`. Escrevi o teste com mock para esse caso, ligando e desligando. Os dois passos passam. O mock guarda o que você pediu e devolve o mesmo valor, sem passar pelo código do provider que tem o defeito.

## O que não dá para conferir no plan

Troquei o primeiro teste para `command = plan` e ele parou com `Unknown condition value`. O ID da tabela só existe depois do `apply`, e comparar dois valores desconhecidos não dá verdadeiro nem falso.

Para esse caso, uso `apply` com mock. Também é possível fixar um valor no plano com `override_during = plan`. Prefiro `plan` para contagens, chaves e validações, e `apply` para as ligações entre recursos.

## Qual teste pega qual erro

| Verificação | O que ela pega | O que passa por ela |
| --- | --- | --- |
| `terraform validate` | Sintaxe, tipos e referências | Lógica com os valores reais |
| `test` com mock | Laços, chaves, validações, ligações entre recursos | Substituições, defeitos do provider, tudo o que depende da conta |
| `plan` do provider real sobre um state | Substituições e diferenças de configuração | O que o provider envia e o que a API responde |
| `apply` contra uma API falsa | O que o provider envia | O que a AWS aceitaria |
| `apply` em conta de teste | Permissões, cotas, limites e formatos | Tráfego e escala de produção |

Nenhuma linha substitui a de baixo. As duas primeiras são baratas e rodam em todo pull request. O `plan` real costuma já estar no pipeline, e só ajuda se alguém ler as substituições. A API falsa só vale quando há uma suspeita concreta, como a do segundo plano que não termina. A conta de teste é a única que confirma que funciona.

Há um caso em que o `terraform test` com o provider real cria recursos de verdade: basta esquecer o `mock_provider`, já que o padrão é `apply`. Em um pipeline com credenciais, eu trataria isso como risco e daria ao job de testes com mock nenhuma credencial.

## O que foi testado

- **Exemplos:** Terraform 1.17.3 e provider AWS 6.75.0. Cada resultado citado saiu de uma execução, inclusive os testes que passaram e não deveriam.
- **Correção:** o módulo com a postcondition falhou com o mock padrão e passou com os testes acima.
- **Recriação da associação e `auto_import`:** o comportamento do provider real vem dos testes dos posts anteriores, com state local e uma API falsa.

Nada foi aplicado em uma conta AWS. A última linha da tabela é experiência geral e documentação, não resultado deste exemplo.

## O que eu levaria para o próximo projeto

- **Olhar o `-verbose` uma vez por teste novo.** O defeito apareceu em uma linha que faltava, sem nenhum `fail`.
- **Declarar a resposta de cada `data`.** O vazio do mock é uma suposição que ninguém escreveu.
- **Fazer o teste falhar de propósito.** Eu só soube que o `!= ""` não servia porque esperava vermelho.
- **Colocar a regra no módulo quando ela vale em produção.** O teste confere a regra, e quem aplica recebe a mesma mensagem.
- **Não citar mock como prova de mudança segura.** Ele não enxerga uma recriação.
- **Escrever o que ficou de fora.** "Testado" sem dizer como faz o leitor supor a última linha da tabela.
