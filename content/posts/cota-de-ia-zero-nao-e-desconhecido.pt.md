---
title: 'Zero não é "não sei": como mostrar cota de IA sem inventar número'
description: >-
  Um medidor de cota erra feio quando trata uma leitura que falhou como 0%.
  Estas são as regras que uso no QuotaLantern para separar vazio, velho,
  desconhecido e cheio.
author: Caio Barbieri
category: Linux
tags:
  - Linux
  - Ferramentas
  - Interface
  - Testes
date: '2027-01-07'
published: true
coverImage: /images/posts/cota-desconhecida/capa.webp
---
Imagine um anel na barra do sistema que mostra quanto você já usou da sua assinatura de IA. Ele está vazio. Você começa uma tarefa longa.

Vazio pode querer dizer duas coisas. Ou você não usou nada, ou o programa não conseguiu ler. A primeira é uma ótima notícia. A segunda é a ausência de notícia, desenhada do mesmo jeito.

O [QuotaLantern](https://github.com/caiolombello/quotalantern) é meu app de bandeja para Linux que mostra essas cotas. A ideia veio do [CodexBar](https://github.com/steipete/CodexBar), de Peter Steinberger, feito para macOS. Boa parte do código existe para que o desenho nunca diga mais do que o programa sabe. Este post reúne as regras.

O app foi escrito com a ajuda de um assistente de IA. Os números dos exemplos são inventados.

## Três respostas que parecem zero

O erro nasce em uma linha comum em qualquer linguagem:

```python
percent = response.get("used_percent") or 0
```

Ela parece cuidadosa. Se o campo não veio, usa zero e segue. Só que zero, aqui, é uma afirmação: "você tem a cota inteira".

| O que aconteceu | O que a linha acima mostra | O que é verdade |
| --- | --- | --- |
| O provedor respondeu 0 | 0% usado | 0% usado |
| O campo mudou de nome | 0% usado | Ninguém sabe |
| O provedor respondeu com erro | 0% usado | Ninguém sabe |

A regra do projeto é que uma leitura só entra no anel se for um número inteiro de 0 a 100. O teste que protege isso tenta estes valores, um por um:

```python
[None, "invalid", True, float("nan"), float("inf"), -1, 101]
```

Todos precisam virar "indisponível", com um erro registrado. O `True` está ali porque, em Python, [booleano é um tipo de inteiro](https://docs.python.org/3/library/stdtypes.html#boolean-type-bool). Um `isinstance(True, int)` responde que sim, e a conta seguiria com 1%.

Há também o caso inverso. Um 0 de verdade precisa continuar aparecendo como 0%. Desconfiar de tudo seria outra forma de esconder a informação.

## Uma leitura boa envelhece

Um "35% usado" de cinco minutos atrás ajuda. O mesmo número de ontem engana, e com a cara de quem está certo.

Cada leitura guarda a hora em que foi feita. Depois de dez minutos sem renovação, ela perde a cor e deixa de contar como confirmada. Uma leitura com horário no futuro, ou sem fuso, também não vale: se não dá para calcular a idade, não dá para chamar de recente.

O estado da leitura aparece com símbolo e palavra:

| Marca | Significado |
| --- | --- |
| `✓ Fresh` | Lida há até dez minutos |
| `◷ Older` ou `◷ Stale` | Existe, mas já não confirma nada |
| `? Unknown` | Não há dado de cota |
| `! Error` | A leitura falhou |
| `○ Not connected` | O provedor não foi configurado |

No anel, um provedor sem leitura ganha um traço pontilhado, e um com leitura velha, tracejado. Nenhum dos dois vira arco vazio. O símbolo existe porque só a cor não basta: verde e vermelho são o par que muita gente não distingue.

"Não conectado" recebe um tratamento próprio. Quem nunca configurou um provedor não tem um problema de leitura, então ele fica fora do anel.

## Por que não existe um total

O próximo pedido natural é um número só. Tenho dois provedores, um em 100% e outro em 20%. A média é 60%.

Esse 60% não serve para nada. No primeiro, você está parado. No segundo, tem folga. Nenhum dos dois está em 60%, e a cota que sobra em um não pode ser gasta no outro.

As janelas têm o mesmo problema. Um limite de cinco horas e um semanal medem coisas diferentes, e somar os dois não produz uma cota. Para cada provedor, o app escolhe **uma** janela, a mais usada, e diz qual é.

Eu acertei essa parte cedo e errei o desenho. Até a versão alpha.4, o anel inteiro tomava a cor da pior leitura. Com um provedor no limite, ele ficava todo vermelho, e a leitura natural era "acabou tudo". O texto ao lado explicava qual provedor era. Quase ninguém lê o texto ao lado de um anel vermelho.

Na [alpha.5](https://github.com/caiolombello/quotalantern/releases/tag/v0.1.0-alpha.5), cada provedor ganhou o seu pedaço do anel. O mesmo exemplo agora mostra um trecho vermelho cheio e um trecho verde com um quinto preenchido. O app escreve a regra junto: "um segmento por provedor, nunca um total ou uma média".

## Dinheiro é outra medida

Alguns provedores não têm cota. Eles cobram por uso, e a resposta vem em dinheiro. Esses valores aparecem em moeda e nunca entram no anel, porque US$ 12 não são 12% de nada.

Aqui o "não sei" fica mais traiçoeiro, porque a resposta vem em páginas. Se a primeira diz US$ 5 e a segunda falha, o programa tem US$ 5 na mão. É um número verdadeiro e um total falso.

As regras para o total:

- **Todas as páginas ou nenhum total.** Uma falha no meio descarta a soma.
- **Lista vazia e completa vale zero.** Se o provedor disse que não há gastos nem mais páginas, zero é uma resposta.
- **Fim incerto é erro.** Sem a informação de que as páginas acabaram, o total não é confirmado.
- **Cursor repetido para a leitura.** Se a próxima página é a mesma de antes, o programa não fica girando nem somando duas vezes.
- **Cada provedor com a sua unidade.** A OpenAI informa dólares e a Anthropic informa centavos. Dividir os dois por cem deixaria um deles cem vezes menor.

A diferença entre o segundo e o terceiro item é a que mais me interessa. Os dois recebem uma lista vazia. Só um deles sabe que ela terminou.

## O que foi testado

- **Suíte completa:** rodei os 176 testes do projeto para este post, na versão alpha.5, e todos passaram. Eles usam respostas inventadas, com rede, subprocessos e arquivos pessoais bloqueados.
- **O que isso prova:** o app trata essas respostas do jeito descrito aqui.
- **O que não prova:** que os provedores continuam respondendo nesse formato. Eles podem mudar sem avisar. Quando mudarem, o esperado é que a tela mostre erro, e não 0%.

O QuotaLantern está em alpha. As regras de leitura estão em [`presentation.py`](https://github.com/caiolombello/quotalantern/blob/v0.1.0-alpha.5/codexbar_linux/presentation.py), e os casos estranhos, em [`test_meter_regressions.py`](https://github.com/caiolombello/quotalantern/blob/v0.1.0-alpha.5/tests/test_meter_regressions.py).

## O que eu levaria para o próximo projeto

Isto vale para qualquer painel: disco, fila, orçamento, alarmes.

- **Procurar os `or 0` do código.** Cada um é um lugar onde uma falha vira boa notícia.
- **Dar um desenho próprio ao desconhecido.** Se ele se parece com o vazio, alguém vai ler como vazio.
- **Guardar a hora junto com o valor.** Sem ela, não há como saber quando parar de acreditar.
- **Desconfiar da média.** Ela só ajuda quando a sobra de um lado cobre a falta do outro.
- **Testar o zero verdadeiro junto com os falsos.** É o par que mostra se o programa sabe a diferença.
