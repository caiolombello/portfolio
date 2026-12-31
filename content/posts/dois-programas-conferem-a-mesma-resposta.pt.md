---
title: 'Escrevi a mesma regra duas vezes, e a primeira versão estava errada'
description: >-
  O bornage verify responde se a internet entra em uma subnet por um internet
  gateway. Um segundo programa, escrito do zero a partir da mesma regra,
  discordou oito vezes. Nas oito, o erro era do primeiro.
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
A subnet está associada a uma tabela de rotas chamada `private`. A rota padrão dessa tabela aponta para um NAT Gateway. Alguém pergunta se a internet consegue entrar ali, e a resposta sai rápido: não, a rota vai para o NAT.

Só que a mesma tabela tem uma segunda rota, `::/0`, para um internet gateway. É a rota padrão do IPv6, e a coluna que todo mundo olha não a mostra.

Esse ambiente é sintético. Montei para mostrar a pergunta que o comando `verify` do [bornage](https://github.com/caiolombello/bornage) responde. O bornage é minha ferramenta de inventário da AWS, somente leitura, e foi escrito com a ajuda de um assistente de IA.

## Uma afirmação, e não uma lista

Comandos de inventário devolvem listas. Quem aprova uma mudança de rede tem outra pergunta: isto continua valendo?

O `verify` recebe uma afirmação e uma subnet ou VPC:

```bash
bornage verify no-internet-gateway-path subnet-ad29ae06b7f5bdace \
  --snapshot depois.json
```

Este é o trecho principal da resposta para a subnet da abertura:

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

O `default_route_target` continua mostrando o NAT. O `path` mostra por onde a internet entra.

São três respostas possíveis:

| Resposta | Quando |
| --- | --- |
| `violated` | Cada passo do caminho foi observado, e o caminho está na resposta |
| `satisfied` | Tudo de que a resposta depende foi lido, e não há caminho |
| `inconclusive` | Faltou ler algo, ou a rota sai do que o modelo conhece |

A terceira serve para não transformar falta de permissão em boa notícia. Em outro teste, tirei a tabela do arquivo e marquei a leitura como cortada. A resposta foi `inconclusive`, com o motivo `route_table_not_visible`. O código de saída só é zero quando tudo está `satisfied` e nenhuma leitura falhou, então o comando pode barrar um pipeline.

## O teste que só sabia o que eu sabia

Um `satisfied` errado é a pior falha possível aqui. Alguém confia nele e aprova.

O código em Go já tinha uma tabela de casos e um gerador de redes aleatórias. O gerador montava cada rede a partir da resposta que ela deveria ter, e conferia se o programa chegava a ela.

O limite está na própria construção. Se a resposta vem antes da rede, só aparecem redes que quem escreveu o gerador soube imaginar. Um caso esquecido no código também fica esquecido no teste.

## Um segundo juiz

A saída foi escrever a regra de novo. O segundo programa foi feito a partir do [documento que define a regra](https://github.com/caiolombello/bornage/blob/v0.13.0/docs/adr/0012-verify.md), sem compartilhar código com o primeiro e com outra estrutura. O de Go monta um grafo. O outro procura nas linhas do inventário a cada pergunta.

Com dois programas independentes, ninguém precisa saber a resposta certa de antemão. Dá para gerar redes estranhas, com dados faltando ou que se contradizem, e perguntar aos dois. Quando discordam, pelo menos um está errado.

Na primeira comparação, sobre 20 mil redes aleatórias, oito vereditos foram diferentes. **O código em Go estava errado nos oito.** Eram dois defeitos:

- **Desconhecido igual a desconhecido.** Uma subnet cuja VPC não era conhecida combinava com uma tabela cuja VPC também não era. Dois dados ausentes viravam uma coincidência, e o resultado era `satisfied`.
- **Só a última exclusão contava.** O VPC Block Public Access aceita exclusões. Quando havia duas para a mesma subnet, o programa guardava uma. Esse trecho era mais antigo que o `verify` e já estava em duas versões publicadas, dentro de outros comandos.

O segundo defeito diz mais sobre o método. Ele não estava no código novo, e sim em um trecho reaproveitado, que já tinha testes e parecia resolvido.

## Quanto cada teste enxerga

Para medir, 16 erros foram colocados de propósito no código em Go, incluindo os dois reais:

| Quem procurou | Erros encontrados, de 16 |
| --- | --- |
| Segundo juiz | 16 |
| Tabela de casos | 14 |
| Redes aleatórias com resposta pronta | 8 |

A tabela de casos parece bem na foto, mas ela já incluía os casos dos dois erros reais, porque o segundo juiz os encontrou antes. Os outros dois que ela deixou passar viraram casos também.

## Do teste para dentro do programa

Na versão 0.12.0, o segundo juiz existia só nos testes. Na 0.13.0, ele roda em toda chamada do `verify`:

- **Os dois concordam:** o veredito vale.
- **Os dois discordam:** a resposta vira `inconclusive`, com `judges_disagree`.
- **O segundo falha:** a resposta vira `inconclusive`, com `judge_failed`.

Ele pode retirar um veredito e não pode criar um. Assim, um defeito nele custa uma resposta, e não uma aprovação indevida.

O segundo juiz foi escrito em [Blood](https://github.com/anomalyco/blood), uma linguagem muito nova, que os próprios autores chamam de pré-alfa inicial. Por isso ele roda isolado, em WebAssembly, sem acesso a arquivo, rede ou credencial. A linguagem foi uma escolha minha, por querer usá-la. Um segundo juiz em Go teria achado os mesmos erros. O que ajuda é escrever a regra duas vezes.

O custo medido foi de cerca de 0,1 segundo por execução e 3 MB no binário. Toda mudança na regra agora é feita em dois lugares.

## O que ele não prova

- **A regra pode estar errada.** Os dois juízes seguem o mesmo documento. Se ele descreve mal a AWS, os dois erram juntos.
- **O autor é o mesmo.** Os programas não compartilham código, mas podem compartilhar um mal-entendido.
- **`satisfied` não significa privada.** Um load balancer, um peering, um Transit Gateway ou uma VPN ainda podem levar até a subnet. Por isso o nome da afirmação é `no-internet-gateway-path`, e não `private`.

Para caminhos de pacote em uma rede grande, a AWS tem o [Network Access Analyzer](https://docs.aws.amazon.com/vpc/latest/network-access-analyzer/what-is-network-access-analyzer.html), que conhece muito mais tipos de recurso. O `verify` responde uma pergunta menor, também sobre um inventário salvo, sem criar nada na conta.

## O que foi testado

Para este post, rodei a versão 0.13.0 com os dados sintéticos que vêm no repositório e três arquivos de inventário: o original, um com a rota IPv6 acrescentada e um com a leitura cortada. Rodei também os testes do `verify`: nas 20 mil redes aleatórias, com 115.379 vereditos, os dois juízes não discordaram. Os 16 erros plantados e as medidas de custo vêm dos [registros](https://github.com/caiolombello/bornage/blob/v0.13.0/docs/adr/0014-two-judges.md) do [projeto](https://github.com/caiolombello/bornage/blob/v0.13.0/docs/adr/0013-blood.md), e eu não os repeti. Nada aqui rodou contra uma conta real.

## O que eu levaria para o próximo projeto

- **Dar nome ao que se afirma.** "Privada" promete demais. Uma afirmação estreita pode ser conferida.
- **Desconfiar de comparação entre dois vazios.** Nulo igual a nulo é um jeito silencioso de chegar à resposta errada.
- **Escrever de novo, e não traduzir.** Uma cópia em outra linguagem repete os erros. A segunda versão precisa nascer da regra.
- **Deixar o conferente apenas vetar.** Quem confere não deve conseguir aprovar sozinho.
- **Guardar isso para o que é caro errar.** Duas implementações custam o dobro para manter. Aqui a regra é pequena, e um "sim" errado abre uma rede.
