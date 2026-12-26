---
title: 'Um aviso por descarga: o que um alerta de bateria ensina sobre alertas'
description: >-
  Comparar a bateria com 20% leva uma linha. Avisar uma vez só, sem repetir nem
  perder o aviso, exige histerese, memória e saber se a mensagem chegou.
author: Caio Barbieri
category: Linux
tags:
  - Linux
  - Rust
  - Alertas
  - Ferramentas
date: '2027-01-14'
published: true
coverImage: /images/posts/alerta-bateria/capa.webp
---
O mouse está com 20% de bateria. O programa avisa. Meio minuto depois, a leitura diz 21%. Mais meio minuto, 20% de novo.

São dois avisos ou um?

Para quem está usando o mouse, é um. A bateria está acabando e a pessoa já sabe. Para um código que só compara o número com o limite, são dois, e podem virar dez até o fim da tarde.

O [PeriGauge](https://github.com/caiolombello/perigauge) é meu monitor de bateria para mouse, teclado e fone no Linux. Ele lê os aparelhos a cada 30 segundos e avisa em 20%, 10% e 5%. Comparar com o limite foi a parte fácil. O resto do código de avisos responde a quatro perguntas que servem para qualquer alerta, inclusive os de produção.

O programa foi escrito com a ajuda de um assistente de IA. As sequências de leitura abaixo são as dos testes, e não medições de um aparelho.

## Quando o problema acabou?

O começo de um alerta é claro: a bateria chegou a 20%. O fim é que falta definir. Se o fim for "passou de 20%", uma leitura que oscila encerra e reabre o alerta sem parar.

A solução se chama histerese: o ponto de saída fica longe do ponto de entrada. O aviso de 20% só pode se repetir depois que a bateria chega a 25%, ou depois que o aparelho vai para o carregador.

| Leituras seguidas | Avisos | Por quê |
| --- | ---: | --- |
| 21, 20, 21, 22, 20, 24, 19 | 1 | Oscilou perto do limite, sem se recuperar |
| 18, 26, 19 | 2 | Passou de 25, então a segunda queda é nova |
| 9, carregador em 12, 9 | 2 | A carga encerra o ciclo, mesmo curta |

Em Rust, a regra é uma condição:

```rust
if percent >= threshold(policy, announced)
    .saturating_add(policy.hysteresis)
{
    memory.announced = current.filter(|s| *s < announced);
}
```

A última linha cuida de uma recuperação parcial. Se o aviso crítico de 10% saiu e a bateria subiu para 16%, o crítico pode voltar a tocar, mas o de 20% continua contado como dado. A situação melhorou um degrau, e não dois.

Alertas de servidor têm o mesmo problema e uma ferramenta parecida. No Prometheus, [`keep_firing_for`](https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/) mantém o alerta ativo por um tempo depois que a condição some, e evita que ele feche e abra a cada oscilação. O PeriGauge usa distância e o Prometheus usa tempo.

## O que já foi avisado?

Com três limites, aparece outra pergunta. A bateria caiu de 20% para 10%. É o mesmo problema ou um novo?

Tratei como o mesmo problema, mais grave. O programa guarda a maior gravidade já anunciada na descarga e só fala de novo se ela subir. Uma descarga inteira, `50, 20, 19, 10, 9, 5, 4`, produz três avisos.

Se a primeira leitura do dia já é 8%, sai só o aviso crítico. O de 20% não aparece antes para cumprir a sequência, porque não diria nada novo.

Essa memória fica em disco. Sem isso, cada reinício do serviço esqueceria o que já disse, e reiniciar viraria uma forma de repetir alertas.

O balãozinho na tela segue a mesma ideia. O programa guarda o número da notificação e pede ao desktop que [substitua a anterior](https://specifications.freedesktop.org/notification/latest/protocol.html). O aviso de 10% entra no lugar do de 20%, em vez de os dois ficarem empilhados.

## A leitura merece um alerta?

Nem todo número recebido vale um aviso. O PeriGauge fica quieto quando:

- **o aparelho não está presente;**
- **a leitura é antiga**, e o aparelho pode já ter sido carregado;
- **não há leitura;**
- **a porcentagem é uma estimativa.**

O último caso vem de alguns aparelhos da Logitech, que informam só a tensão da bateria. O programa converte a tensão em porcentagem com uma curva típica. O resultado serve para desenhar um medidor. Para acordar alguém, não: uma curva genérica pode errar vários pontos, e o aviso de 5% diria uma coisa que ninguém mediu.

Há uma exceção que faz sentido. Se o próprio aparelho informa "nível baixo" ou "nível crítico", o aviso sai. A decisão é de quem conhece a bateria.

## O aviso chegou?

Esta é a pergunta mais fácil de esquecer. O código decide avisar, marca como avisado e envia. Se o envio falhar, a memória diz que a pessoa sabe, e ela não sabe.

A ordem importa. No PeriGauge, a decisão trabalha em uma cópia da memória. A cópia só vira a memória oficial se o desktop confirmar que recebeu:

```rust
match sender(&message(device, alert, pt), candidate.notification_id) {
    Ok(id) => {
        candidate.notification_id = id;
        memory.insert(device.id.clone(), candidate);
    }
    Err(error) => eprintln!("perigauge: {}: {error}", device.id),
}
```

Se a tela de notificações não estava pronta, como pode acontecer logo depois do login, o aviso continua devendo. Na leitura seguinte, o programa tenta de novo.

Isso cria um risco pequeno na direção contrária. Se a notificação aparece e o programa cai antes de gravar, ela pode aparecer outra vez. Entre repetir um aviso de bateria e perder o último antes de o teclado desligar, prefiro repetir.

A confirmação também tem limite. Ela diz que o desktop aceitou a mensagem. Não diz que alguém leu, e o modo "não perturbe" continua mandando.

## O que foi testado

- **Regras de aviso:** rodei os dez testes dessa parte para este post, e todos passaram. Eles cobrem as sequências da tabela, a primeira leitura já baixa, a leitura estimada e o envio que falha.
- **Aparelhos de verdade:** o projeto registra leituras em um Keychron M6, um Logitech MX Keys por Bluetooth e um Galaxy Buds3 Pro. A [tabela de compatibilidade](https://github.com/caiolombello/perigauge/blob/main/docs/COMPATIBILITY.md) separa o que foi visto em hardware do que só passou em teste.
- **Falta conferir:** no MX Keys, um ciclo completo de carga com os avisos reais. Os receptores da Logitech também estão pendentes.

O PeriGauge está em alpha. O código dos avisos está em [`notify.rs`](https://github.com/caiolombello/perigauge/blob/v0.1.0-alpha.3/src/notify.rs).

## O que eu levaria para o próximo projeto

Antes de criar um alerta, de bateria ou de banco de dados, eu responderia por escrito:

1. **Quando ele começa e quando termina?** Se for o mesmo número, ele vai piscar.
2. **O que faz ele tocar de novo?** Piorar é um bom motivo. Continuar igual, em geral, não é.
3. **A leitura é recente e medida?** Um alerta sobre dado velho gasta a confiança dos próximos.
4. **Como sei que ele chegou?** Marcar como enviado antes de enviar é o jeito mais simples de perder um alerta.
5. **O que acontece depois de um reinício?** Repetir tudo e esquecer tudo são os dois padrões ruins.
