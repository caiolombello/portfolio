---
title: 'AWS CLI ou ferramenta própria para agentes? Os erros caíram, os tokens não'
description: >-
  Dois modelos responderam às mesmas perguntas sobre uma conta AWS real, com o
  AWS CLI e com o bornage. O modelo menor errou menos, o maior não precisou da
  ferramenta e a economia de tokens não apareceu.
author: Caio Barbieri
category: IA e operação em nuvem
tags:
  - AWS
  - Agentes de IA
  - MCP
  - AWS CLI
  - bornage
date: '2026-12-23'
published: true
coverImage: /images/posts/agentes-aws-cli/capa.webp
---
Um agente recebe acesso de leitura a uma conta AWS e uma pergunta: quais certificados vencem nos próximos 30 dias? Ele roda `aws acm list-certificates`, recebe uma lista vazia, repete a consulta em outras 16 regiões e conclui que não existe certificado nenhum. O certificado existia, na primeira região consultada.

O [bornage](https://caiolombello.github.io/bornage/) é um CLI e servidor MCP que oferece aos agentes só operações de leitura, em contas declaradas em um arquivo. A hipótese era que ele reduziria três problemas do AWS CLI puro: contexto gasto com saídas longas, consultas erradas e leituras fora do escopo pedido. Este post mostra o que se confirmou e o que não.

## O teste

A conta tinha cerca de 85 recursos, boa parte criada com Terraform só para isso: instâncias, volumes, balanceador, bancos, certificado e rede. Foram doze perguntas de rotina, como estas:

- Quais volumes EBS não estão presos a nada?
- Quais instâncias RDS seriam afetadas se este security group mudasse?
- Com que IP público as instâncias desta subnet aparecem na internet?
- Quais certificados vencem em 30 dias?

Cada pergunta rodou três vezes por modelo e por ferramenta, e um script conferiu as respostas.

| Modelo | Ferramenta | Acertos | Leu outra região | Tokens de entrada | Custo por pergunta |
| --- | --- | ---: | ---: | ---: | ---: |
| Haiku 5.5 | AWS CLI | 32/36 | 5/33 | 10.719 | US$ 0,0011 |
| Haiku 5.5 | bornage | 36/36 | 0/33 | 15.907 | US$ 0,0011 |
| Sonnet 5.5 | AWS CLI | 36/36 | 0/33 | 8.007 | US$ 0,0101 |
| Sonnet 5.5 | bornage | 36/36 | 0/33 | 11.045 | US$ 0,0119 |

A coluna "Leu outra região" deixa de fora a única pergunta que era sobre outra região.

## A economia de tokens não apareceu

Nos dois modelos, o bornage gastou mais tokens de entrada. Eles já escrevem boas expressões `--query`, que devolvem só a resposta. O bornage acrescenta um envelope com conta, região e o que ficou de fora, e as instruções dele acompanham toda requisição.

Com o Sonnet, o acerto foi o mesmo por cerca de 18% a mais. Para um modelo desse porte, em uma conta pequena e com uma role bem restrita, o AWS CLI deu conta.

## Onde a ferramenta fez diferença

**Certificados.** Sem o parâmetro `--includes`, o [`list-certificates`](https://docs.aws.amazon.com/cli/latest/reference/acm/list-certificates.html) não devolve certificados de curva elíptica, e o da conta era um deles. O Haiku errou nas três execuções. Em uma delas respondeu: "No ACM certificates exist in this account". O Sonnet, diante da mesma lista vazia, repetiu a consulta pedindo todos os tipos de chave e acertou. O bornage sempre pede todos.

Esse erro é difícil de perceber: o comando funciona, o código de saída é zero e a resposta vem sem ressalva.

**Escopo.** Em 5 de 33 execuções, o Haiku leu outras regiões, embora a pergunta fosse sobre uma só. Três foram as dos certificados, em que ele varreu as 17 regiões habilitadas. As outras duas foram sobre Elastic IPs, e ali uma política da organização negou o acesso. Em uma delas ele tinha o IP certo, mas respondeu `null` porque não pôde confirmar as demais regiões.

No bornage não existe parâmetro para sair do alvo configurado. Uma instrução no prompt pede que o agente fique no escopo; a falta do parâmetro não deixa escolha.

## Onde o bornage perdeu

Depois, a mesma conta recebeu security groups até chegar a 1.010, e o teste ganhou três perguntas sobre eles. Somando os dois modelos, o AWS CLI acertou 18 de 18. O bornage acertou 8.

A causa era um limite de 1.000 itens por leitura. O bornage avisava que a lista estava cortada, mas o aviso não responde à pergunta. Com o limite em 10.000, o resultado passou a 18 de 18.

A mudança não custou contexto. O que chega ao modelo é a saída, que tem um limite próprio e menor. A leitura podia crescer sem que o agente recebesse um token a mais.

## O que esse teste não prova

- Foram uma conta, uma região e dois modelos do mesmo fornecedor, com três execuções por pergunta.
- As perguntas vieram do próprio projeto do bornage, e oito das doze também serviram para melhorá-lo.
- Nas quatro escritas depois, as duas ferramentas acertaram tudo, e o bornage gastou mais tokens.

## O que levar para a sua ferramenta

- **Procure as omissões silenciosas da API.** Um padrão que esconde resultados engana mais que uma mensagem de erro.
- **Tire o parâmetro em vez de escrever a regra.** O que a ferramenta não aceita não depende da obediência do modelo.
- **Separe o limite de leitura do limite de saída.** Só o segundo protege o contexto.
- **Teste com o modelo menor.** Foi nele que a diferença apareceu; o maior contornou o problema sozinho.
- **Meça os tokens antes de prometer economia.** Aqui a hipótese não se confirmou.

As perguntas, o script e os resultados completos estão na [avaliação publicada no repositório](https://github.com/caiolombello/bornage/blob/main/docs/agent-evaluation.md).
