---
title: 'Como incorporar ao IPAM as redes que já existem'
description: >-
  O pool novo não sabe que uma VPC antiga já usa aquele bloco. Classifique o
  legado, escolha entre importar, reservar e ignorar, e evite o plano do
  Terraform que recria a VPC.
author: Caio Barbieri
category: Redes e governança AWS
tags:
  - AWS
  - IPAM
  - VPC
  - Terraform
  - Migração
date: '2027-01-04'
published: true
coverImage: /images/posts/ipam-redes-existentes/capa.webp
---
O pool de produção tem `10.0.0.0/14` provisionado e uma única alocação: o `/20` da VPC de pagamentos. No painel, quase todo o espaço está livre. Só que a VPC de faturamento usa `10.1.0.0/16` desde antes de o IPAM existir. O pool não a conhece e, no que depende dele, aquele `/16` ainda pode ser entregue a outra equipe.

A [hierarquia de pools](/blog/ipam-multi-account-hierarquia-de-pools.pt) desta série resolveu as VPCs novas. Este texto trata das antigas: como registrar o espaço que elas ocupam sem recriar nada, e o que fazer com as que não cabem no desenho.

O exemplo é sintético: contas, IDs, nomes e endereços são fictícios.

## Descoberto não é alocado

Com a integração ao AWS Organizations, o IPAM descobre as VPCs das contas-membro e as lista em *Resources*. Isso não significa que o espaço delas esteja protegido. A [documentação](https://docs.aws.amazon.com/vpc/latest/ipam/monitor-cidr-compliance-ipam.html) separa os estados:

| Estado | Tem alocação no pool? | Verifica sobreposição? | Verifica as regras do pool? |
| --- | --- | --- | --- |
| `managed` | Sim | Sim | Sim |
| `unmanaged` | Não | Sim | Não |
| `ignored` | Não | Não | Não |

A VPC de faturamento está em `unmanaged`: visível, mas sem alocação. A garantia da API que entrega blocos também tem esse limite. A [`AllocateIpamPoolCidr`](https://docs.aws.amazon.com/AWSEC2/latest/APIReference/API_AllocateIpamPoolCidr.html) promete que o CIDR devolvido não vai se sobrepor a outras *alocações do mesmo pool*. Ela não menciona VPCs que o IPAM apenas descobriu.

Por isso, o objetivo da migração é transformar espaço usado em espaço alocado. Aprovar o tamanho, a localização ou o dono de cada rede é uma discussão posterior.

## Três formas de registrar uma rede antiga

**Importar.** Com `auto_import` ligado, o pool procura recursos dentro do seu intervalo e cria as alocações. A VPC passa a `managed` e não é alterada. As [regras de importação](https://docs.aws.amazon.com/vpc/latest/ipam/create-top-ipam.html) têm consequências práticas:

- o pool precisa ter locale, então a raiz do exemplo não importa nada;
- a importação acontece mesmo se a VPC violar as regras do pool, e ela pode ser marcada como não conforme;
- entre CIDRs que se sobrepõem, só o maior é importado;
- entre CIDRs idênticos, um é escolhido ao acaso;
- um CIDR que se sobrepõe a uma alocação existente não é importado;
- a importação leva algum tempo, sem prazo documentado nessa página.

**Reservar.** Uma [alocação manual](https://docs.aws.amazon.com/vpc/latest/ipam/manually-allocate-ipam.html) ocupa um bloco sem associá-lo a um recurso. A documentação cita como uso a representação de redes on-premises, que o IPAM não teria como descobrir. Para uma VPC, ela tem um custo: como o espaço já fica alocado, a reserva impede a importação posterior, até ser removida.

**Ignorar.** Marcar a VPC como `ignored` [devolve ao pool o espaço alocado a ela](https://docs.aws.amazon.com/vpc/latest/ipam/change-monitoring-state-ipam.html), se houver, e desliga a verificação de sobreposição. É o oposto de proteger. Serve para redes que nunca serão roteadas junto com as demais, como VPCs padrão que ninguém usa. Se a VPC padrão puder ser apagada, apagar é melhor.

Minha escolha para o exemplo: importar toda VPC, reservar somente o que não é VPC e ignorar por exceção, com motivo registrado.

## O inventário do exemplo

A conta de rede (`111111111111`) administra o IPAM. As VPCs estão nas contas de produção (`222222222222`) e não produção (`333333333333`), além de uma VPC na própria conta de rede. Todas ficam em `sa-east-1`.

| VPC | CIDR | Situação |
| --- | --- | --- |
| `pagamentos-prod` | `10.0.16.0/20` | Criada pelo pool `prod`, já gerenciada |
| `faturamento-prod` | `10.1.0.0/16` | Dentro do pool `prod` |
| `relatorios-prod` | `10.2.0.0/25` | Dentro do pool, menor que o `/24` permitido |
| `catalogo-prod` | `10.2.64.0/20` | Mesmo bloco de `catalogo-copia` |
| `catalogo-copia` | `10.2.64.0/20` | Cópia criada na conta de não produção |
| `ferramentas-dev` | `10.3.0.0/20` | Desenvolvimento dentro do bloco de produção |
| `antiga-prod`, `antiga-dev`, `antiga-egress` | `10.240.0.0/16` a `10.242.0.0/16` | Fora dos pools regionais |
| `parceiro` | `172.20.0.0/16` | Fora até da raiz |
| `default-prod`, `default-dev` | `172.31.0.0/16` | VPCs padrão, iguais entre si |

As três `antiga-*` são as redes do [primeiro post da série](/blog/hub-and-spoke-aws-caminho-do-trafego.pt), criadas antes de haver um plano de endereçamento. Há também um datacenter em `10.200.0.0/16`, que nenhuma API da AWS vai listar.

Com doze linhas, uma tabela resolve. Com trezentas, prefiro que a classificação seja um script, porque ela será refeita até a lista de pendências zerar. O script abaixo lê a saída de [`get-ipam-resource-cidrs`](https://docs.aws.amazon.com/cli/latest/reference/ec2/get-ipam-resource-cidrs.html), não chama a AWS e não altera nada:

```python
import json
import sys
from ipaddress import ip_network

# Pools de ambiente e blocos do pool legado, por região.
POOLS = {
    ("sa-east-1", "prod"): ["10.0.0.0/14"],
    ("sa-east-1", "nonprod"): ["10.4.0.0/14"],
    ("sa-east-1", "shared"): ["10.8.0.0/14"],
    ("sa-east-1", "legado"): ["10.240.0.0/14", "172.20.0.0/16"],
}
MASCARAS = range(16, 25)  # /16 a /24, a regra dos pools de ambiente


def rede(vpc):
    return ip_network(vpc["ResourceCidr"])


def pool_de(vpc):
    for (regiao, nome), blocos in POOLS.items():
        if regiao == vpc["ResourceRegion"]:
            if any(rede(vpc).subnet_of(ip_network(b)) for b in blocos):
                return nome
    return None


def classificar(vpc, todas):
    outras = [v["ResourceId"] for v in todas
              if v["ResourceId"] != vpc["ResourceId"] and rede(v).overlaps(rede(vpc))]
    pool = pool_de(vpc)
    tags = {t["Key"]: t["Value"] for t in vpc.get("ResourceTags", [])}
    if pool and outras:
        return f"decidir: disputa {pool} com {', '.join(outras)}"
    if pool is None:
        return "fora dos pools" + (f"; sobrepoe {', '.join(outras)}" if outras else "")
    avisos = []
    if pool != "legado":
        if rede(vpc).prefixlen not in MASCARAS:
            avisos.append(f"mascara /{rede(vpc).prefixlen}")
        if tags.get("ambiente") != pool:
            avisos.append(f"tag ambiente={tags.get('ambiente')}")
    return f"importar em {pool}" + (f", nao conforme: {'; '.join(avisos)}" if avisos else "")


if __name__ == "__main__":
    recursos = json.load(sys.stdin)["IpamResourceCidrs"]
    vpcs = [r for r in recursos
            if r["ResourceType"] == "vpc" and ":" not in r["ResourceCidr"]]
    pendentes = [v for v in vpcs if v["ManagementState"] == "unmanaged"]
    for v in sorted(pendentes, key=rede):
        print(f'{v["ResourceCidr"]:<16} {v.get("ResourceName", v["ResourceId"]):<18} {classificar(v, vpcs)}')
```

```bash
aws ec2 get-ipam-resource-cidrs --profile rede-leitura --region sa-east-1 \
  --ipam-scope-id ipam-scope-0eeeeffff00001111 \
  --output json | python3 classificar.py
```

Executei o script com um JSON sintético que reproduz a tabela. A saída foi esta:

```text
10.1.0.0/16      faturamento-prod   importar em prod
10.2.0.0/25      relatorios-prod    importar em prod, nao conforme: mascara /25
10.2.64.0/20     catalogo-prod      decidir: disputa prod com vpc-catalogo-copia
10.2.64.0/20     catalogo-copia     decidir: disputa prod com vpc-catalogo-prod
10.3.0.0/20      ferramentas-dev    importar em prod, nao conforme: tag ambiente=nonprod
10.240.0.0/16    antiga-prod        importar em legado
10.241.0.0/16    antiga-dev         importar em legado
10.242.0.0/16    antiga-egress      importar em legado
172.20.0.0/16    parceiro           importar em legado
172.31.0.0/16    default-prod       fora dos pools; sobrepoe vpc-default-dev
172.31.0.0/16    default-dev        fora dos pools; sobrepoe vpc-default-prod
```

A classificação é uma previsão baseada nas regras documentadas. Quem decide o estado final é o IPAM, e a comparação entre os dois é a verificação do fim do processo.

### O que fazer com os casos difíceis

**`relatorios-prod` e `ferramentas-dev`** devem ser importadas mesmo erradas. Não conforme significa ocupada e visível, que é melhor do que livre no papel. A pendência fica registrada no próprio IPAM até alguém migrar a rede ou aceitar a exceção.

**`catalogo-prod` e `catalogo-copia`** não podem coexistir em uma rede roteada. Se o `auto_import` for ligado assim, a escolha será aleatória. Para controlar o resultado, marque a cópia como `ignored` antes de ligar a importação, espere `catalogo-prod` ficar `managed` e então remova o `ignored` da cópia. Pelas regras acima, ela não poderá ser importada, porque o bloco já terá dono, e voltará a aparecer como sobreposta. Essa sequência é uma dedução minha a partir da documentação; teste com uma VPC descartável antes de depender dela. O último passo importa: deixar a cópia ignorada esconderia o conflito.

**As VPCs padrão** ficam fora do plano. No exemplo, ninguém as usa: elas seriam apagadas depois de confirmada a ausência de interfaces de rede.

## Um pool só para o legado

As redes `10.240.0.0/16` a `10.242.0.0/16` estão dentro da raiz `10.0.0.0/8`, mas a raiz não tem locale e, portanto, não importa. Seria possível reservar o intervalo manualmente. As VPCs, porém, continuariam `unmanaged` e poderiam aparecer como sobrepostas à própria reserva, já que o IPAM também [considera alocações manuais](https://docs.aws.amazon.com/vpc/latest/ipam/monitor-cidr-compliance-ipam.html) nessa verificação.

Preferi criar um pool `legado` por região, com importação ligada e **sem compartilhamento pelo RAM**. Ele recebe as VPCs antigas e as contas de workload não conseguem pedir blocos dele. O tamanho do que resta ali é uma medida simples do trabalho pendente.

O código complementa o módulo da hierarquia de pools, na conta de rede:

```hcl
locals {
  # Blocos de VPCs antigas que estao fora dos pools regionais.
  legado = {
    "sa-east-1" = ["10.240.0.0/14", "172.20.0.0/16"]
  }

  # Redes que nao sao recursos da AWS: ninguem vai importa-las.
  reservas = {
    "datacenter-matriz" = "10.200.0.0/16"
  }

  legado_cidrs = merge([
    for regiao, cidrs in local.legado : {
      for cidr in cidrs : "${regiao}/${cidr}" => { regiao = regiao, cidr = cidr }
    }
  ]...)

  # So os blocos fora do 10.0.0.0/8 precisam entrar na raiz.
  fora_da_raiz = toset([
    for l in values(local.legado_cidrs) : l.cidr
    if cidrhost("${cidrhost(l.cidr, 0)}/${split("/", local.raiz)[1]}", 0) != cidrhost(local.raiz, 0)
  ])
}

resource "aws_vpc_ipam_pool_cidr" "raiz_legado" {
  for_each = local.fora_da_raiz

  ipam_pool_id = aws_vpc_ipam_pool.raiz.id
  cidr         = each.value
}

# Um pool por regiao, sem compartilhamento: recebe as VPCs antigas
# e nao entrega bloco para VPC nova.
resource "aws_vpc_ipam_pool" "legado" {
  for_each = local.legado

  address_family      = "ipv4"
  ipam_scope_id       = aws_vpc_ipam.main.private_default_scope_id
  source_ipam_pool_id = aws_vpc_ipam_pool.raiz.id
  locale              = each.key
  description         = "legado em ${each.key}"
  auto_import         = true
}

resource "aws_vpc_ipam_pool_cidr" "legado" {
  for_each = local.legado_cidrs

  ipam_pool_id = aws_vpc_ipam_pool.legado[each.value.regiao].id
  cidr         = each.value.cidr

  depends_on = [aws_vpc_ipam_pool_cidr.raiz, aws_vpc_ipam_pool_cidr.raiz_legado]
}

resource "aws_vpc_ipam_pool_cidr_allocation" "reserva" {
  for_each = local.reservas

  ipam_pool_id = aws_vpc_ipam_pool.raiz.id
  cidr         = each.value
  description  = each.key

  depends_on = [aws_vpc_ipam_pool_cidr.raiz]
}
```

O bloco `10.240.0.0/14` inclui `10.243.0.0/16`, que nenhuma VPC usa. Aceitei a sobra para manter um bloco só. Se esse espaço fizer falta, liste os três `/16`.

Nos pools de ambiente, acrescente duas coisas ao recurso `aws_vpc_ipam_pool.ambiente`:

```hcl
  auto_import = true
  allocation_resource_tags = {
    ambiente = each.value.ambiente
  }
```

A regra de tag é o que torna `ferramentas-dev` visível como não conforme no pool `prod`. Ela também passa a valer para as VPCs novas: quem alocar do pool sem a tag `ambiente` correta terá a criação recusada. Avise as equipes antes.

## O plano que recria a VPC

Depois da importação, a VPC de faturamento está em `managed`, com uma alocação no pool `prod`. Parece natural atualizar o código dela para refletir isso:

```hcl
resource "aws_vpc" "faturamento" {
  cidr_block        = "10.1.0.0/16"
  ipv4_ipam_pool_id = "ipam-pool-0aaaabbbbccccdddd" # não faça isso
}
```

Montei um state local com essa VPC e rodei o `plan` com o provider AWS 6.75.0:

```text
  # aws_vpc.faturamento must be replaced
-/+ resource "aws_vpc" "faturamento" {
      + ipv4_ipam_pool_id = "ipam-pool-0aaaabbbbccccdddd" # forces replacement
...
Plan: 1 to add, 0 to change, 1 to destroy.
```

No provider, `ipv4_ipam_pool_id` é um parâmetro de criação, e mudá-lo exige um recurso novo. Sem a linha, o mesmo state produz `No changes`. A importação acontece do lado do IPAM, então **o código da VPC antiga continua como está**, com `cidr_block` literal. Um comentário ao lado do CIDR, dizendo que o bloco é gerenciado pelo pool, evita que alguém tente corrigir a aparente inconsistência.

Para ampliar essa VPC no futuro, o bloco adicional pode vir do pool sem tocar no recurso principal, com [`aws_vpc_ipv4_cidr_block_association`](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/vpc_ipv4_cidr_block_association):

```hcl
resource "aws_vpc_ipv4_cidr_block_association" "expansao" {
  vpc_id              = aws_vpc.faturamento.id
  ipv4_ipam_pool_id   = var.ipam_pool_id
  ipv4_netmask_length = 20
}
```

## Desligar a importação não funcionou pelo Terraform

Eu pretendia recomendar que o `auto_import` fosse desligado ao fim da migração. Ao testar a volta de `true` para `false`, o `apply` terminou com sucesso, mas o plano seguinte mostrou a mesma mudança:

```text
      ~ auto_import = true -> false
Plan: 0 to add, 1 to change, 0 to destroy.
```

O teste usou um servidor local no lugar da API do EC2, que registrou o que o provider 6.75.0 enviou:

```text
{'Action': 'ModifyIpamPool', 'Description': 'prod', 'IpamPoolId': 'ipam-pool-0aaa'}
```

O campo `AutoImport` não está na chamada. O [código do provider](https://github.com/hashicorp/terraform-provider-aws/blob/v6.75.0/internal/service/ec2/vpc_ipam_pool.go) só o inclui quando o valor é verdadeiro. Meu servidor respondia sempre `true`, então o teste prova a omissão na chamada, não a reação da AWS a ela. Se você precisar desligar a importação com essa versão, use a CLI e confira o resultado:

```bash
aws ec2 modify-ipam-pool --profile rede-admin --region sa-east-1 \
  --ipam-pool-id ipam-pool-0aaaabbbbccccdddd --no-auto-import
```

O problema me fez rever a recomendação. Deixar a importação ligada nos pools de ambiente também registra uma VPC criada à mão dentro do intervalo, enquanto a SCP não existir. O preço é que essa VPC ganha uma alocação sem ter pedido. Para o exemplo, prefiro pagar esse preço.

## A ordem da migração

O período perigoso é o intervalo entre abrir o pool e terminar a importação. Se uma equipe pedir um bloco nesse meio-tempo, pode receber o endereço de uma VPC antiga, e a antiga deixará de ser importável.

1. **Pause as alocações.** Suspenda os pipelines que criam VPCs a partir dos pools ou retire temporariamente o compartilhamento. Se os pools ainda não foram compartilhados, melhor: faça tudo antes.
2. **Exporte e classifique.** Resolva os casos `decidir` antes de ligar qualquer importação.
3. **Crie o pool legado e as reservas.** O datacenter entra aqui.
4. **Ligue o `auto_import`** nos pools de ambiente.
5. **Espere e compare.** Repita o script até restarem somente as exceções conhecidas.
6. **Libere as alocações.**
7. **Aplique a SCP por último.** A [política documentada pela AWS](https://docs.aws.amazon.com/vpc/latest/ipam/scp-ipam.html) nega `CreateVpc` e `AssociateVpcCidrBlock` sem um pool do IPAM. As VPCs antigas não são afetadas por existirem, mas ampliar uma delas com CIDR literal deixará de funcionar.

Para o passo 5, duas consultas complementam o script. A primeira mostra o que virou alocação. A segunda pergunta ao pool qual seria o próximo `/20`, sem alocá-lo:

```bash
aws ec2 get-ipam-pool-allocations --profile rede-leitura --region sa-east-1 \
  --ipam-pool-id ipam-pool-0aaaabbbbccccdddd \
  --query 'IpamPoolAllocations[].{cidr:Cidr,tipo:ResourceType,recurso:ResourceId}'

aws ec2 allocate-ipam-pool-cidr --profile rede-admin --region sa-east-1 \
  --ipam-pool-id ipam-pool-0aaaabbbbccccdddd \
  --netmask-length 20 --preview-next-cidr
```

A segunda usa a mesma ação IAM que aloca de verdade. Esquecer `--preview-next-cidr` cria uma alocação manual, então ela não cabe em um perfil de leitura.

## O que foi testado

- **Terraform:** o módulo completo, com a hierarquia do post anterior e o pool legado, passou por `fmt`, `validate` e um `terraform test` com provider simulado, na versão 1.17.3 com o provider AWS 6.75.0.
- **Recriação da VPC:** `plan` com state local, com e sem o ID do pool.
- **`auto_import`:** `apply` contra um servidor local que imita duas ações do EC2.
- **Classificação:** o script rodou com os dados sintéticos da tabela.

Nada foi aplicado em uma conta AWS. O comportamento da importação, os estados e a SCP vêm da documentação. Não medi quanto tempo a importação leva.

## O que eu levaria para o próximo projeto

- **Importe antes de compartilhar.** A migração é mais simples quando ninguém consegue pedir blocos ainda.
- **Prefira uma rede não conforme a uma rede desconhecida.** A primeira ocupa o próprio espaço.
- **Não use `ignored` para limpar o painel.** Ele devolve o bloco ao pool e apaga o alerta de sobreposição.
- **Deixe o código da VPC antiga em paz.** Acrescentar o pool planeja a destruição da rede.
- **Desconfie de um `apply` que termina bem.** Rode um segundo `plan`; foi ele que mostrou o problema do `auto_import`.
- **Guarde a SCP para o final.** Antes disso, ela bloqueia quem ainda não tem alternativa.

Com o espaço registrado, falta decidir quem conversa com quem. O próximo post da série trata de segmentação no Transit Gateway: tabelas separadas por ambiente e exceções que não abrem a rede inteira.
