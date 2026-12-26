---
title: '79 skills instaladas e o agente não abre a certa'
description: >-
  Com a biblioteca inteira instalada, a lista pode perder descrições. Um núcleo de
  25 skills e um hook que busca o resto a cada pedido acertaram em proporção
  parecida, com menos custo. O que a medição mostra e o que ela não alcança.
author: Caio Barbieri
category: IA e operação em nuvem
tags:
  - Agentes de IA
  - Claude Code
  - Skills
  - Contexto
date: '2027-02-01'
published: true
coverImage: /images/posts/skills-sob-demanda/capa.webp
---
Um agente recebe um pedido curto: criar um índice em uma tabela grande do Postgres sem travar a aplicação. A biblioteca tem uma skill para isso, `database-migrations`, e ela está instalada. Mesmo assim, o agente pode responder de memória e nunca abrir o arquivo.

Medi esse tipo de falha em pedidos curtos de áreas diferentes. Com a biblioteca inteira instalada, o agente abriu a skill esperada em 17 de 30 execuções. Nas outras 13, o arquivo estava no disco e não entrou na resposta.

A [biblioteca](https://github.com/caiolombello/skills) é minha e tem 79 skills. Este post explica por que instalar tudo não basta, o que coloquei no lugar e até onde os números permitem concluir alguma coisa.

## O agente escolhe por uma lista

Uma skill é uma pasta com um `SKILL.md`: nome, descrição e instruções. O texto completo só entra no contexto quando a skill é usada. Antes disso, o modelo vê uma lista de nomes e descrições e decide por ela.

Essa lista tem limite. Segundo a [documentação do Claude Code](https://code.claude.com/docs/en/skills), os nomes sempre aparecem, mas parte das descrições é retirada quando a lista passa de um orçamento de caracteres, proporcional a 1% da janela de contexto. As primeiras a sair são as das skills menos usadas.

Os tamanhos da biblioteca em dezembro de 2026:

| Conjunto | Skills | Caracteres |
| --- | ---: | ---: |
| Só os nomes | 79 | 1.434 |
| Descrições do núcleo | 25 | 5.770 |
| Descrições de todas | 79 | 17.980 |
| Texto completo de todas | 79 | 805.664 |

Em uma janela de 200 mil tokens, 1% são 2 mil tokens, ou uns 8 mil caracteres na conta grosseira de quatro por token. As descrições somam mais que o dobro disso, sem contar as skills que vêm com o cliente e com plugins. Em uma janela de 1 milhão, o orçamento sobe para uns 40 mil caracteres, e esta biblioteca caberia.

Quando há corte, ele atinge o caso em que a skill mais ajudaria. Uma skill de uso raro é a primeira a perder a descrição, e é justamente ali que o modelo tem só o nome para se orientar.

## As saídas que considerei

**Aumentar o orçamento da lista.** O Claude Code tem a opção `skillListingBudgetFraction`. Resolve o corte, mas toda conversa passa a carregar a lista maior, inclusive as que não usam skill nenhuma.

**Deixar parte da biblioteca só com o nome.** A opção `skillOverrides` permite isso, e a lista cabe. O modelo perde a frase que diz quando usar cada uma.

**Escrever uma regra.** Uma linha no arquivo de instruções pedindo ao agente que procure uma skill antes de responder. É barato, e depende de o modelo obedecer.

**Instalar um núcleo e buscar o resto.** Vinte e cinco skills de uso frequente ficam na lista. As outras continuam no disco, e um script procura entre elas a cada pedido.

Fiquei com a última.

## Um hook que procura antes do modelo

O evento [`UserPromptSubmit`](https://code.claude.com/docs/en/hooks) roda um comando quando a pessoa envia o pedido, antes de o modelo começar. O que o comando imprime entra no contexto. A configuração fica no `~/.claude/settings.json`:

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "python3 -B \"$HOME/.agents/skills/search-skill-catalog/scripts/find_skill.py\" --hook",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

O [script](https://github.com/caiolombello/skills/blob/main/search-skill-catalog/scripts/find_skill.py) tem 281 linhas, usa só a biblioteca padrão do Python e não acessa a rede. Ele lê os arquivos `SKILL.md`, ordena por BM25 e imprime até três sugestões. Uma execução na minha máquina levou 0,23 s.

Quatro escolhas definem o desenho:

- **Pesos por campo.** Uma palavra no nome vale 3; na descrição, 2; na seção "When to use", 1; no resto do texto, 0,1. Sem isso, uma skill longa venceria por citar de tudo.
- **Frases negativas ficam de fora.** "Not for Kubernetes" faria a skill aparecer em pedidos de Kubernetes.
- **Uma tabela de tradução.** As skills estão em inglês e os pedidos chegam em português. "Índice" precisa encontrar "index".
- **Silêncio como padrão.** Abaixo de uma pontuação mínima, nada é impresso. Qualquer erro do script também resulta em silêncio, para não atrapalhar o pedido.

O retorno traz o nome, um trecho da descrição e o caminho do arquivo. O agente decide se abre.

## O que ele responde

Rodei alguns pedidos direto no script, na minha máquina, que tem o núcleo e algumas skills a mais:

| Pedido | Sugestão |
| --- | --- |
| "preciso criar um índice numa tabela grande do postgres sem travar" | `database-migrations` |
| "o backup do banco nunca foi restaurado, como testo?" | `disaster-recovery` |
| "o site não aparece no Google" | `web-discoverability` |
| "os pods estão em CrashLoopBackOff" | `kubectl-workflows`, `karpenter-workflows`, `rtk-token-optimized-cli` |
| "o cliente reclamou que o app tá lento" | nenhuma |
| "registra por que escolhemos fila em vez de webhook" | nenhuma |
| "qual a capital da França?" | nenhuma |

O app lento e a decisão sobre a fila são falhas. No primeiro, a busca pôs `performance-optimization` em primeiro lugar, com 3,59 pontos, e o mínimo é 4. O silêncio que evita sugestões ruins também calou uma boa. No segundo, `architecture-decision-records` nem apareceu: "fila" e "escolhemos" não têm tradução na tabela, e busca por termos não entende paráfrase.

A linha dos pods mostra o erro oposto. A primeira sugestão é boa, a segunda é discutível e a terceira, uma ferramenta para economizar tokens, não ajuda em nada.

## A medição

Usei o Claude Code 2.1.357 com o Sonnet em esforço médio, em pastas isoladas, com pedidos curtos de orientação em português. A execução conta quando o agente abre a skill esperada, e todas as esperadas estavam fora do núcleo. O intervalo é o de Wilson, a 95%.

| Configuração | Abriu a skill certa | Intervalo |
| --- | ---: | ---: |
| Biblioteca inteira | 17 de 30 | 39% a 73% |
| Biblioteca inteira e uma regra | 13 de 18 | 49% a 88% |
| Núcleo e hook | 16 de 24 | 47% a 82% |
| Núcleo e uma regra | 2 de 12 | 5% a 45% |
| Núcleo e a skill de busca, sem hook nem regra | 0 de 6 | 0% a 39% |
| Biblioteca com parte só nos nomes | 1 de 6 | 3% a 56% |
| Biblioteca com parte só nos nomes e uma regra | 6 de 18 | 16% a 56% |

O hook não acertou mais que a biblioteca inteira. Foram 67% contra 57%, com intervalos que se sobrepõem em grande parte: essa amostra não separa os dois. A biblioteca inteira com uma regra também ficou na mesma faixa.

O contraste aparece entre as versões do núcleo. Sem o hook, o agente quase nunca foi procurar o que faltava, com a skill de busca instalada ou com uma regra pedindo isso. Ele não sabe o que não está na lista, e nada no pedido o avisa.

O ganho do hook foi de custo: cerca de 20% a 25% a menos por execução que a biblioteca inteira, em 12 tarefas. Nenhuma configuração abriu skill nos pedidos triviais de controle.

## O que esses números não provam

- **São poucas execuções e um modelo só.** Outro modelo pode ler a lista de outro jeito.
- **O hook mudou no meio.** Doze das 24 execuções usaram um protótipo anterior, com a mesma busca, e o ajuste da pontuação para pedidos longos veio depois.
- **O desenho e parte das tarefas nasceram juntos.** Em seis tarefas escritas depois de o desenho estar pronto, o hook acertou 6 de 12 e a biblioteca inteira, 4 de 12. Os dois caíram.
- **Não registrei o corte.** Não confirmei quais descrições o cliente retirou em cada execução. O limite da lista explica o resultado, mas aqui é hipótese.
- **Abrir a skill não é responder melhor.** Contei a abertura do arquivo, sem avaliar a qualidade da resposta.
- **O Codex ficou de fora.** O script aceita o evento dele, mas não medi.

Em 80 pedidos reais de uma máquina, o hook deu sugestão em 13. Não revisei se foram úteis.

## Como ver se você tem o problema

1. Rode `/doctor` e `/context` no Claude Code e veja quanto a lista de skills ocupa e se há descrições cortadas.
2. Escolha cinco skills de uso raro e escreva, para cada uma, um pedido como você escreveria no dia a dia, sem citar o nome dela.
3. Abra uma conversa nova para cada pedido e anote se a skill foi aberta.
4. Repita algumas vezes. Uma execução só engana: a mesma configuração acerta e erra o mesmo pedido.

Se as cinco abrem, não mude nada. Com uma biblioteca pequena, a lista cabe e o hook seria uma peça a mais para manter.

## O que eu levaria para o próximo projeto

- **Trate a lista de skills como espaço disputado.** Cada descrição nova pode tirar outra de vista.
- **Escreva a descrição com as palavras de quem pede.** Ela serve ao modelo e à busca.
- **Não espere que o agente procure o que não vê.** Uma etapa automática antes dele funcionou; a regra escrita, quase nunca.
- **Deixe o aviso ficar calado.** Uma sugestão ruim ocupa contexto em todo pedido.
- **Meça antes de comemorar.** O que apareceu aqui foi um acerto parecido, com custo menor.

A configuração e a tabela original estão no [guia do repositório](https://github.com/caiolombello/skills/blob/main/search-skill-catalog/references/on-demand-setup.md).
