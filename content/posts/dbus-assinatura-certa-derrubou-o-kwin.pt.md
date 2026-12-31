---
title: 'Meu app abria e a sessão inteira fechava: a assinatura D-Bus estava certa'
description: >-
  O Vozena registrava um atalho global no KDE e podia derrubar o KWin. A
  mensagem tinha o tipo correto e três números a menos, e o meu teste garantia
  que continuasse assim.
author: Caio Barbieri
category: Linux
tags:
  - Linux
  - D-Bus
  - KDE Plasma
  - Diagnóstico
date: '2026-12-31'
published: true
coverImage: /images/posts/dbus-kwin/capa.webp
---
Abrir o [Vozena](https://github.com/caiolombello/vozena) podia fechar todos os aplicativos da sessão.

O Vozena é meu app de tratamento de microfone para Linux. Ele não mexe em janelas nem em vídeo. Mesmo assim, em uma máquina com Kubuntu 26.04 e KWin 6.6.6, o compositor caiu duas vezes, em 21 e 26 de outubro. As quedas vieram entre 40 ms e 3 s depois de o Vozena abrir, com a mesma mensagem no journal:

```text
type invalid 0 not a basic type
```

A causa era uma lista com um número onde o outro lado esperava quatro. A correção coube em uma linha. O que vale contar é por que nada avisou antes: nem o D-Bus, nem o meu teste, que passava.

A investigação e a correção foram feitas com a ajuda de um assistente de IA. O histórico está no [PR da versão 0.5.1](https://github.com/caiolombello/vozena/pull/3).

## O que um app de microfone faz no compositor

O Vozena tem um atalho para silenciar o microfone de qualquer janela, `Meta+Shift+M`. No Plasma, quem cuida dos atalhos globais é o KGlobalAccel, e os aplicativos falam com ele pelo D-Bus, o canal de mensagens entre processos do desktop.

No Plasma 6 com Wayland, esse serviço não roda sozinho. O KWin [cria o KGlobalAccel dentro do próprio processo](https://github.com/KDE/kwin/blob/v6.6.6/src/globalshortcuts.cpp). E o KWin é o compositor, o programa que desenha a tela e de que todas as janelas Wayland dependem.

Então a cadeia era esta:

1. O Vozena abre e pergunta se o atalho está livre.
2. A pergunta chega ao KGlobalAccel, dentro do KWin.
3. A leitura da mensagem aborta o processo.
4. O KWin cai e leva junto os aplicativos da sessão.

Um erro ao registrar um atalho deveria custar o atalho. Aqui custou a sessão, porque o serviço mora no processo mais importante do desktop.

## A mensagem estava correta e incompleta

Toda mensagem D-Bus leva uma assinatura que descreve os tipos. A do atalho é `(ai)`: uma estrutura com uma lista de inteiros. O Vozena enviava a lista com o único número que tinha, a combinação de teclas:

```text
antes    [301989965]
depois   [301989965, 0, 0, 0]
```

O número é a soma dos códigos de Meta, Shift e M no Qt. As duas versões têm a assinatura `(ai)`, e o barramento entrega as duas. Uma lista de inteiros pode ter qualquer tamanho, e [a assinatura não tem como dizer "exatamente quatro"](https://dbus.freedesktop.org/doc/dbus-specification.html#type-system).

O quatro vem do Qt: um atalho pode ser uma sequência de até quatro combinações. Do lado do KDE, a leitura [era esta](https://github.com/KDE/kglobalaccel/blob/v6.24.0/src/kglobalshortcutinfo_dbus.cpp):

```cpp
argument.beginArray();
argument >> s1 >> s2 >> s3 >> s4;
```

São quatro leituras seguidas, sem perguntar se a lista acabou. Na segunda, não havia mais nada. A libdbus tratou isso como uso inválido da biblioteca e abortou o processo.

Um programa feito com a biblioteca do próprio KDE nunca cai nisso, porque a função que escreve completa a lista com zeros. O Vozena não usa essa biblioteca. Ele monta a chamada com o `busctl`, para não carregar mais uma dependência, e assim a regra dos quatro números ficou por minha conta. Eu não sabia que ela existia.

## O teste protegia o defeito

Eu tinha um teste para essa chamada. Ele conferia os argumentos um a um:

```python
self.assertEqual(calls[0][9:],
                 ["(ai)s", "1", "301989965", "yeti-voz"])
```

O `"1"` é o tamanho da lista. O teste passava porque comparava o código com a minha ideia de como a mensagem devia ser. Quem conhecia o formato certo era o KDE, e ele não participava do teste.

Pior: se alguém corrigisse o código, esse teste ficaria vermelho. Ele tinha virado o guardião do erro.

| Teste | Pergunta que responde | Teria achado o defeito? |
| --- | --- | --- |
| Argumentos com `busctl` simulado | O código envia o que eu planejei? | Não |
| Resposta simulada do KDE | O código entende a resposta esperada? | Não |
| Registro em um KWin de verdade | O outro lado aceita o que eu envio? | Sim |

Os dois primeiros continuam úteis. Eles são rápidos e pegam mudanças acidentais. Só não provam que o contrato está certo.

## Reproduzir sem derrubar a própria sessão

O terceiro teste tem um problema prático: se ele falhar no desktop em uso, fecha tudo, inclusive o terminal com o resultado.

A saída foi rodar um KWin separado. O `kwin_wayland --virtual` abre um compositor sem tela. Com um barramento D-Bus próprio e diretórios de configuração temporários, ele não enxerga a sessão real nem os atalhos salvos nela.

Nesse ambiente, a versão antiga derrubou o KWin 6.6.6 na primeira chamada. Com os quatro números, o teste registra o atalho, aciona, desativa, e o KWin continua de pé.

Ele fica desligado por padrão e só roda com uma variável de ambiente, porque depende de um KDE instalado.

## O KDE já tinha corrigido

Quando publiquei a versão 0.5.1, anotei no PR que qualquer programa enviando uma sequência curta ainda derrubaria o KWin, e que valia avisar o projeto. Ao conferir o código para escrever este post, descobri que o aviso estava atrasado.

Em 3 de setembro de 2026, quase dois meses antes da minha correção, entrou no KGlobalAccel [um commit chamado "Parse QKeySequence from QDBusArgument more carefully"](https://github.com/KDE/kglobalaccel/commit/262cc713ac6444498509170749eb4c5ce2f6c7ae). A descrição tem uma frase: a lista recebida pode ser curta demais. Agora a leitura pergunta se a lista acabou e completa com zero:

```cpp
for (int i = 0; i < 4; ++i) {
    if (argument.atEnd()) {
        keys[i] = 0;
    } else {
        argument >> keys[i];
    }
}
```

A correção saiu no KDE Frameworks 6.30. Em 26 de dezembro de 2026, o pacote do Ubuntu 26.04 ainda era o [6.24](https://launchpad.net/ubuntu/+source/kf6-kglobalaccel), sem ela.

Os dois lados precisavam mudar. O serviço não pode cair por causa de uma mensagem ruim de um cliente. E o cliente não pode mandar uma mensagem ruim contando com que o serviço aguente, porque as pessoas ficam anos em uma versão sem a correção.

## O que foi testado

- **Quedas originais:** duas, na mesma versão do KWin e com a mesma mensagem no journal.
- **Reprodução:** em um KWin 6.6.6 virtual, com barramento próprio. A versão antiga derruba; a nova registra, aciona e desativa o atalho.
- **Agora, para este post:** rodei os testes do atalho no código da 0.5.1. Seis passaram, e o que exige o KDE ficou de fora. Não repeti a queda.
- **Não testado:** o Vozena antigo com o KDE Frameworks 6.30. Pela leitura do código, a lista curta passaria a ser aceita.

Se você usa o Vozena no Plasma 6, atualize para a 0.5.1 ou mais nova.

## O que eu levaria para o próximo projeto

- **Tratar a assinatura como o começo do contrato.** Ela diz os tipos. Tamanho, ordem e valores permitidos estão no código de quem lê.
- **Copiar o que o cliente oficial envia.** Bastava capturar uma chamada feita pela biblioteca do KDE para ver os três zeros.
- **Perguntar de onde veio o valor esperado de um teste.** Se saiu da mesma cabeça que escreveu o código, ele confirma o código e nada mais.
- **Saber em qual processo o serviço roda.** Isso define o estrago de um erro bobo.
- **Procurar a correção antes de relatar o defeito.** Uma busca no histórico do arquivo teria me contado em um minuto o que descobri dois meses depois.
