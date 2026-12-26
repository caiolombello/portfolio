---
title: 'O mouse que travava depois de 30 segundos: um pacote que chegou antes da conexão'
description: >-
  Meu mouse Bluetooth congelava meio minuto depois de conectar no Linux. A
  causa era um pacote que o kernel descartava por chegar alguns milissegundos
  cedo demais.
author: Caio Barbieri
category: Linux
tags:
  - Linux
  - Kernel
  - Bluetooth
  - Diagnóstico
date: '2027-01-18'
published: true
coverImage: /images/posts/btusb-pacote-adiantado/capa.webp
---
O mouse conectava, o cursor andava por uns segundos e congelava. Desligar e ligar resolvia, por mais uns trinta segundos. Em algumas conexões o cursor nem chegava a se mexer, embora o sistema mostrasse o mouse como conectado.

Era um Keychron M6 8K, por Bluetooth LE, em um adaptador USB Realtek RTL8852BU, no Fedora.

Minha primeira correção pareceu funcionar e estava no lugar errado. Este post conta o caminho até a causa, a correção de cerca de noventa linhas no driver e o que aconteceu com ela depois, quando o kernel seguiu em frente.

A análise e o patch foram feitos com a ajuda de um assistente de IA. Os testes rodaram no meu hardware, e os números abaixo vêm das capturas e dos logs dessa máquina.

## A pista estava em uma linha do log

A cada conexão do mouse, o kernel escrevia isto:

```text
Bluetooth: hci0: ACL packet for unknown connection handle 16
```

Todo pacote de dados Bluetooth chega ao computador com um número, o *handle*, que diz a qual conexão ele pertence. O kernel aprende esse número quando o adaptador avisa que a conexão foi estabelecida. Se chega um pacote com um número que ele não conhece, [ele registra a linha acima e descarta o pacote](https://github.com/gregkh/linux/blob/v7.2.11/net/bluetooth/hci_core.c#L3863-L3866).

O estranho é que logo depois o handle 16 passava a existir, e era justamente o do mouse.

## A primeira correção tratou o sintoma

O cursor que não se mexia tinha uma explicação visível. Todo dispositivo de entrada entrega ao sistema um *Report Map*, a descrição do formato dos dados que vai enviar. O do mouse chegava cortado, e sem ele o sistema não sabia ler os movimentos.

Reparei que, com um MTU maior, o mapa vinha truncado. MTU, aqui, é o tamanho máximo de cada mensagem do ATT, o protocolo que o mouse usa para trocar dados. Alterei o BlueZ, a parte do Bluetooth que roda fora do kernel, para forçar o menor valor permitido, 23 bytes, só para esse modelo.

O mapa passou a chegar inteiro, com 166 bytes. O cursor andou. Registrei como resolvido.

Pouco depois, o mouse congelou de novo. Eu tinha corrigido o mapa, e a linha do log continuava lá. Uma causa que explica só um dos sintomas ainda é uma hipótese.

## O que a captura mostrou

O `btmon` grava o que passa entre o adaptador e o sistema, na ordem em que o kernel recebe. Este é um resumo de uma conexão:

```text
#86  51.920719  <  LE Extended Create Connection
#89  51.952376  >  ACL handle 16: ATT Exchange MTU Request, RX MTU 247
#90  51.954673  >  LE Enhanced Connection Complete, handle 16, success
```

O pacote 89 é o mouse dizendo "aceito mensagens de até 247 bytes, e você?". O pacote 90 é o adaptador avisando que a conexão com o mouse existe. A pergunta chegou 2,3 ms antes da conexão.

Pelo ar, a ordem só pode ter sido a outra. A inversão acontece no USB, porque os dois tipos de mensagem [usam canais separados](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/Core-54/out/en/host-controller-interface/usb-transport-layer.html): eventos, como o aviso de conexão, vão pelo endpoint de interrupção; dados vão pelo endpoint bulk. Cada um é lido por conta própria, e nada ali garante a ordem entre eles.

Isso explica os dois sintomas:

1. O kernel descarta a pergunta do mouse, que nunca recebe resposta.
2. O mouse segue funcionando enquanto espera. O ATT dá [30 segundos para uma transação terminar](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/Core-54/out/en/host/attribute-protocol--att-.html). Depois disso, quem perguntou não pode mandar mais nada por aquele canal, nem notificações. Os movimentos do mouse são notificações.
3. Sem a negociação, o mouse também devolvia o mapa cortado. O MTU de 23 bytes contornava essa parte e deixava a outra intacta.

O BlueZ nunca viu o pacote perdido. Nenhuma alteração nele poderia respondê-lo.

## A opção que já existia no driver

O driver `btusb` tem uma opção para esse tipo de inversão, `force_poll_sync`, ligada por padrão no Fedora. Ela segura os dados por um intervalo de leitura do endpoint de interrupção, para dar tempo de o evento passar na frente.

Nesse adaptador, o intervalo é de cerca de 1 ms, e o aviso de conexão demorava mais que isso. Desligar a opção também não mudou nada: o pacote chegou 3,4 ms adiantado, e o mouse congelou.

O problema de esperar um tempo fixo é escolher o número. Curto demais, falha. Longo demais, atrasa todos os pacotes de todos os dispositivos. A informação que importa é outra: o kernel já conhece aquele handle?

## Segurar só o pacote que ninguém reconhece

O [patch](https://github.com/caiolombello/btusb-early-acl-fix) faz essa pergunta antes de entregar cada pacote:

```c
static bool btusb_acl_handle_unknown(struct btusb_data *data,
				     struct sk_buff *skb)
{
	u16 handle;

	if (!READ_ONCE(early_acl_hold_ms) || skb->len < HCI_ACL_HDR_SIZE)
		return false;

	handle = hci_handle(__le16_to_cpu(hci_acl_hdr(skb)->handle));

	return !hci_conn_hash_lookup_handle(data->hdev, handle);
}
```

Se o handle é conhecido e não há fila, o pacote segue direto. Se não é, ele espera, e o driver volta a conferir a cada milissegundo. Três cuidados completam a mudança:

- **Prazo.** Depois de 50 ms o pacote é entregue de qualquer jeito, e o kernel decide. Um handle que nunca vai existir não pode prender a fila.
- **Ordem.** Enquanto houver um pacote esperando, os seguintes entram atrás dele, mesmo que sejam de conexões conhecidas.
- **Registro.** Cada pacote salvo deixa uma linha no log, com o tempo de espera. Sem isso, eu não saberia dizer se a correção está agindo ou se o problema só não apareceu naquele dia.

Com o driver corrigido e o BlueZ original, sem o remendo do MTU, as três primeiras conexões registraram isto:

```text
Bluetooth: hci0: Delivered early ACL for handle 16 after 12 ms
Bluetooth: hci0: Delivered early ACL for handle 16 after 5 ms
Bluetooth: hci0: Delivered early ACL for handle 16 after 4 ms
```

O mapa veio inteiro e o mouse passou dos trinta segundos. Uma das conexões durou mais de nove minutos, com pausas sem uso.

Esses tempos são maiores que os 2,3 ms e 3,4 ms das capturas porque medem outra coisa: a espera até o kernel terminar de registrar a conexão, e não até o aviso chegar.

## Distribuir sem confiar no acaso

O `btusb` atende muitos adaptadores, e um módulo de kernel errado pode deixar a máquina sem Bluetooth. Por isso o instalador, feito com DKMS, não aplica o patch direto. Para cada kernel, ele:

1. baixa o `btusb.c` da versão correspondente do Linux;
2. compila esse arquivo **sem alterações** e compara o resultado com o módulo da distribuição;
3. só aplica o patch se os dois forem iguais.

Se a distribuição alterou o driver, a instalação para e o módulo original continua em uso.

## Dois meses depois, o patch não estava mais lá

O DKMS recompila o módulo a cada kernel novo. Ao juntar os logs para este post, contei os pacotes descartados e os salvos nos doze boots mais recentes:

| Kernel | Descartados | Salvos | Correção |
| --- | ---: | ---: | --- |
| 7.2.13 | 4 | 0 | Ausente |
| 7.2.15 | 1 | 5 | Carregada no decorrer do uso |
| 7.3.3 | 0 | 2 | Ativa |
| 7.3.4 | 0 | 3 | Ativa |
| 7.3.6 | 7 | 0 | Ausente |

Os dez pacotes salvos esperaram 5 ms, menos um, que esperou 3 ms. Nenhum chegou ao limite de 50.

A última linha é a que interessa. No 7.3.6, o `btusb.c` [foi renomeado para `btusb_main.c`](https://github.com/gregkh/linux/blob/v7.3.6/drivers/bluetooth/btusb_main.c). Eu sabia que a mudança viria no Linux 7.4 e tinha escrito isso no README. Ela chegou antes, em uma versão estável, como pré-requisito de outra correção.

O módulo corrigido deixou de existir para aquele kernel, e o original assumiu. Foi o comportamento que projetei, e ele é seguro. Só que a falha aparece no meio da saída de uma atualização do sistema, e ninguém lê isso. O mouse volta a perder pacotes, em silêncio.

O 7.3.6 também trouxe [uma correção de ordem entre eventos e dados](https://github.com/torvalds/linux/commit/fa96916cfd05ceb1c26af0b2ea73daf5481cad2d) no mesmo driver. Ela trata do caso em que o evento já chegou e os dados passam na frente dentro do driver. No meu, o evento ainda não chegou, e os sete descartes aconteceram com ela presente.

## O lugar certo é o kernel

A mesma inversão foi relatada em outros adaptadores, um Intel e um Edimax. Há [uma discussão na lista do Bluetooth no Linux](https://lists.openwall.net/linux-kernel/2026/07/31/1885) com outra abordagem: segurar o pacote no núcleo do Bluetooth, e não em um driver. É um lugar melhor, porque vale para qualquer adaptador.

A proposta de julho usava uma espera de até 4 ms. Pelos meus tempos, esse limite ficaria apertado para o RTL8852BU, e um dos pacotes esperou 12 ms. Em 25 de dezembro de 2026, o código principal do kernel ainda descartava o pacote.

Enquanto isso não muda, meu patch é um remendo com manutenção. Quem tem o receptor de 2,4 GHz do mouse pode usá-lo e ignorar tudo isto.

## O que foi testado

- **Causa:** capturas com o `btmon` mostram a pergunta do mouse antes do aviso de conexão, com `force_poll_sync` ligado e desligado. Em nenhuma aparece a resposta.
- **Correção:** Linux 7.2.11 e BlueZ 5.87 sem alterações, em um só adaptador e um só mouse. A contagem dos boots seguintes vem do log do kernel.
- **Sem captura:** os sete descartes do 7.3.6. O log prova que o pacote se perdeu, e não registra o que o mouse fez depois.

Não testei os adaptadores Intel e Edimax. A regra dos 30 segundos vem da especificação; a ligação dela com o congelamento é apoiada pelo teste, já que responder ao pacote fez o problema sumir.

## O que eu levaria para o próximo projeto

- **Desconfiar da correção que deixa a mensagem de erro no log.** Se a causa foi embora, a mensagem também deveria ir.
- **Levar a sério um tempo redondo.** Trinta segundos quase nunca é acaso. Alguém esperou uma resposta e desistiu.
- **Capturar na fronteira entre as camadas.** O BlueZ não tinha como registrar um pacote que nunca recebeu.
- **Esperar por uma condição, com prazo.** Um atraso fixo troca uma corrida por outra.
- **Fazer a correção deixar rastro.** Foi a contagem no log que mostrou que ela tinha sumido.
- **Avisar quando a proteção sai.** Voltar ao original com segurança é bom. Voltar sem ninguém saber é só o defeito de novo.
