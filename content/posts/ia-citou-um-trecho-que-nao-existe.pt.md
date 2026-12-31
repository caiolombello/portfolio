---
title: 'A IA citou um trecho que não existe: o que fazer com a frase?'
description: >-
  Pedir fontes a um modelo não garante que elas existam. No FalaTrace, cada
  citação é conferida contra o que foi enviado, e uma citação válida ainda não
  prova que a frase está certa.
author: Caio Barbieri
category: IA e operação em nuvem
tags:
  - Agentes de IA
  - FalaTrace
  - TypeScript
  - Testes
date: '2027-02-04'
published: true
coverImage: /images/posts/citacao-inexistente/capa.webp
---
Você pergunta a um assistente o que foi decidido na reunião. Ele responde:

```text
Ana aprovou o orçamento [[s999999]]. Bruno discordou [[s000002]] [[s000003]].
```

Cada marcador deveria levar a um trecho da transcrição. O `s000002` leva. O `s000003` não foi enviado, e o `s999999` não existe.

A resposta parece bem apoiada, com três referências em duas frases. A primeira frase, justamente a que envolve dinheiro, não tem apoio nenhum.

O exemplo é sintético e está nos testes do [FalaTrace](https://github.com/caiolombello/falatrace), meu app de notas de reunião para Linux e macOS. Você anota durante a conversa, a IA completa depois, e cada linha que ela escreve aponta para o momento da gravação. O app é experimental e foi escrito com a ajuda de um assistente de IA.

## A citação também é texto gerado

Quando pedimos fontes a um modelo, ele escreve a fonte do mesmo jeito que escreve o resto. O formato costuma sair certo. O número dentro dele pode ser inventado.

Um link quebrado em um texto comum incomoda. Aqui ele faz pior, porque a presença da referência é o que convence a pessoa a não conferir.

A parte boa é que isso pode ser verificado sem outro modelo. O programa sabe quais trechos enviou. Se um marcador aponta para fora dessa lista, ele é falso, e dá para saber com uma busca em um mapa.

## Trechos com nome próprio

Antes de enviar a transcrição, o FalaTrace dá um identificador a cada trecho: `s000001`, `s000002` e assim por diante. Quando a pergunta envolve várias reuniões, o identificador leva a reunião junto, como `m2:s000050`.

O modelo recebe os trechos com esses nomes e deve usá-los nas respostas. O tempo da gravação não vem do modelo. Ele devolve o identificador, e o programa procura o minuto no próprio registro. Assim, um horário errado não pode ser inventado na resposta.

## Tolerar a forma, e não o conteúdo

O modelo nem sempre segue o formato pedido. Estes casos estão nos testes, com o resultado esperado:

| O modelo escreveu | O programa entende |
| --- | --- |
| `[s000001]` | `[[s000001]]` |
| `[[s000001, s000002]]` | Dois marcadores separados |
| `[S000123; s000002]` | Dois marcadores separados |
| `[s000123 12:03 Ana]` | `[[s000123]]`, com o cabeçalho ignorado |
| `[sic]`, `[x]`, `[12:03]` | Texto comum, que fica como está |

Tudo isso é diferença de escrita. O identificador está lá, e só um trecho corresponde a ele.

O caso delicado é o `[[s000001]]` em uma pergunta sobre várias reuniões. Falta dizer qual. Se só uma das reuniões enviadas tem esse trecho, ele é aceito. Se duas têm, o marcador é descartado, porque escolher a mais provável seria inventar no lugar do modelo.

A regra está em um comentário do [código](https://github.com/caiolombello/falatrace/blob/v0.2.0-alpha.23/src/assistant/citations.ts): um marcador que não aponta para nada enviado é removido e relatado, e nunca consertado por palpite.

## Dois lugares, duas respostas ao erro

O que fazer com o marcador falso depende de onde ele apareceu. No FalaTrace há dois comportamentos.

**No resumo, a operação falha.** O resumo vira um arquivo, que alguém vai abrir semanas depois sem lembrar da reunião. Se um item cita um trecho inexistente, o resultado inteiro é recusado:

```typescript
if (cited.segmentIds.some((id) => !ids.has(id))) {
  throw new Error("Summary cited a transcript segment that does not exist");
}
```

**Na conversa, o marcador sai e o texto fica.** A resposta do começo do post vira esta:

```text
Ana aprovou o orçamento. Bruno discordou [[s000002]].
```

Os marcadores retirados vão em uma lista, junto com a resposta.

A escolha tem um custo que aparece no exemplo. A frase sobre o orçamento continua lá, agora sem referência. Ela ficou mais honesta do que com uma fonte falsa, e ainda pode estar errada. Quem lê precisa notar a ausência. Na versão atual, a lista fica nos dados da resposta e a tela não a mostra.

## Onde, e não se

A documentação do projeto resume o limite em uma frase: [citações provam onde, e não se](https://github.com/caiolombello/falatrace/blob/v0.2.0-alpha.23/docs/EVIDENCE-AND-LIMITS.md).

Imagine que o trecho `s000002` seja o Bruno dizendo "não discordo, só quero ver o prazo". A citação existe, o minuto está certo, e a frase "Bruno discordou" está errada. A conferência passa.

O que ela garante é que existe um lugar para ir e ouvir. Isso já muda o trabalho de quem revisa, que troca procurar em uma hora de gravação por escutar alguns segundos. Só que alguém precisa clicar.

Três detalhes ajudam a manter essa diferença visível:

- **Item incerto pede revisão.** O modelo pode marcar um item como incerto, e o resumo inteiro recebe o aviso.
- **Tempo ruim é dito.** Algumas transcrições só têm horários aproximados. Isso fica escrito, para ninguém confiar em um segundo exato que não existe.
- **O que é seu continua seu.** As suas anotações ficam separadas das linhas da IA, e uma nota que o modelo não usou aparece em uma lista, em vez de sumir.

## O que foi testado

Rodei para este post os testes de citação da versão 0.2.0-alpha.23, com 13 casos, e os de evidência e formato dos resumos, com 36. Todos passaram. Eles usam dados sintéticos e não chamam nenhum modelo. Provam que o programa trata os marcadores como descrevi, e não dizem com que frequência um modelo inventa um trecho ou entende mal uma fala. Isso eu não medi.

## O que eu levaria para o próximo projeto

- **Dar nomes às fontes antes de enviar.** Sem identificador, conferir a citação vira comparar textos parecidos.
- **Pedir ao modelo só o que ele precisa escolher.** Horário, título e link vêm do sistema, a partir do identificador.
- **Aceitar variações de escrita e recusar ambiguidades.** Corrigir a pontuação é seguro. Escolher entre duas fontes não é.
- **Decidir o erro pelo destino do texto.** Um documento guardado pode falhar inteiro. Uma conversa pode seguir sem o marcador.
- **Dizer o que a referência garante.** Uma fonte que existe é o começo da conferência, e não o fim.
