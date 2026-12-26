---
title: 'The mouse that froze after 30 seconds: a packet that beat its own connection'
description: >-
  My Bluetooth mouse froze half a minute after connecting on Linux. The cause
  was a packet the kernel threw away for arriving a few milliseconds too
  early.
author: Caio Barbieri
category: Linux
tags:
  - Linux
  - Kernel
  - Bluetooth
  - Debugging
date: '2027-01-18'
published: true
coverImage: /images/posts/btusb-pacote-adiantado/capa.webp
---
The mouse would connect, the cursor would move for a few seconds, and then it froze. Turning it off and on fixed it, for another thirty seconds or so. On some connections the cursor never moved at all, even though the system showed the mouse as connected.

It was a Keychron M6 8K, over Bluetooth LE, on a Realtek RTL8852BU USB adapter, running Fedora.

My first fix looked right and was in the wrong place. This post covers the path to the cause, the roughly ninety-line fix in the driver, and what happened to it later, when the kernel moved on.

The analysis and the patch were done with the help of an AI assistant. The tests ran on my hardware, and the numbers below come from that machine's captures and logs.

## The clue was one line in the log

Every time the mouse connected, the kernel wrote this:

```text
Bluetooth: hci0: ACL packet for unknown connection handle 16
```

Every Bluetooth data packet reaches the computer with a number, the *handle*, that says which connection it belongs to. The kernel learns that number when the adapter reports that the connection is up. If a packet arrives with a number it doesn't know, [it logs the line above and drops the packet](https://github.com/gregkh/linux/blob/v7.2.11/net/bluetooth/hci_core.c#L3863-L3866).

The odd part is that handle 16 came into existence right after that, and it was the mouse's.

## The first fix treated the symptom

The cursor that never moved had a visible explanation. Every input device gives the system a *Report Map*, a description of the format of the data it will send. The mouse's arrived cut short, and without it the system couldn't read the movements.

I noticed that the map came truncated when the MTU was larger. MTU here is the maximum size of each message in ATT, the protocol the mouse uses to exchange data. I changed BlueZ, the part of the Bluetooth stack that runs outside the kernel, to force the smallest allowed value, 23 bytes, for this model only.

The map now arrived whole, all 166 bytes. The cursor moved. I marked it as solved.

Not long after, the mouse froze again. I had fixed the map, and the log line was still there. A cause that explains only one of the symptoms is still a hypothesis.

## What the capture showed

`btmon` records what passes between the adapter and the system, in the order the kernel receives it. This is a summary of one connection:

```text
#86  51.920719  <  LE Extended Create Connection
#89  51.952376  >  ACL handle 16: ATT Exchange MTU Request, RX MTU 247
#90  51.954673  >  LE Enhanced Connection Complete, handle 16, success
```

Packet 89 is the mouse saying "I take messages of up to 247 bytes, how about you?". Packet 90 is the adapter reporting that the connection to the mouse exists. The question arrived 2.3 ms before the connection.

Over the air, it can only have happened the other way around. The swap happens on USB, because the two kinds of message [use separate channels](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/Core-54/out/en/host-controller-interface/usb-transport-layer.html): events, such as the connection report, go through the interrupt endpoint; data goes through the bulk endpoint. Each is read on its own, and nothing there guarantees the order between them.

That explains both symptoms:

1. The kernel drops the mouse's question, and the mouse never gets an answer.
2. The mouse keeps working while it waits. ATT allows [30 seconds for a transaction to finish](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/Core-54/out/en/host/attribute-protocol--att-.html). After that, whoever asked can't send anything else on that channel, notifications included. Mouse movements are notifications.
3. Without the negotiation, the mouse also returned the map cut short. The 23-byte MTU worked around that part and left the other one intact.

BlueZ never saw the lost packet. No change there could have answered it.

## The option the driver already had

The `btusb` driver has an option for this kind of swap, `force_poll_sync`, on by default in Fedora. It holds data for one polling interval of the interrupt endpoint, to give the event time to go first.

On this adapter the interval is about 1 ms, and the connection report took longer than that. Turning the option off changed nothing either: the packet arrived 3.4 ms early, and the mouse froze.

The trouble with waiting a fixed time is picking the number. Too short, and it fails. Too long, and it delays every packet from every device. The question that matters is a different one: does the kernel know that handle yet?

## Hold only the packet nobody recognizes

The [patch](https://github.com/caiolombello/btusb-early-acl-fix) asks that before delivering each packet:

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

If the handle is known and nothing is queued, the packet goes straight through. If it isn't, the packet waits, and the driver checks again every millisecond. Three precautions complete the change:

- **Deadline.** After 50 ms the packet is delivered anyway, and the kernel decides. A handle that will never exist can't hold up the queue.
- **Order.** While one packet is waiting, the next ones line up behind it, even if they belong to known connections.
- **Logging.** Each rescued packet leaves a line in the log with how long it waited. Without that, I couldn't tell whether the fix was working or the problem just hadn't shown up that day.

With the fixed driver and the original BlueZ, without the MTU workaround, the first three connections logged this:

```text
Bluetooth: hci0: Delivered early ACL for handle 16 after 12 ms
Bluetooth: hci0: Delivered early ACL for handle 16 after 5 ms
Bluetooth: hci0: Delivered early ACL for handle 16 after 4 ms
```

The map arrived whole and the mouse made it past thirty seconds. One of the connections lasted more than nine minutes, with idle gaps.

These times are longer than the 2.3 ms and 3.4 ms in the captures because they measure something else: the wait until the kernel finishes registering the connection, rather than until the report arrives.

## Shipping it without trusting luck

`btusb` serves many adapters, and a wrong kernel module can leave a machine without Bluetooth. So the installer, built on DKMS, doesn't apply the patch right away. For each kernel, it:

1. downloads `btusb.c` from the matching Linux version;
2. builds that file **unmodified** and compares the result with the distribution's module;
3. applies the patch only if the two are the same.

If the distribution changed the driver, the installation stops and the original module stays in use.

## Two months later, the patch was gone

DKMS rebuilds the module for each new kernel. While collecting logs for this post, I counted the packets dropped and rescued over the twelve most recent boots:

| Kernel | Dropped | Rescued | Fix |
| --- | ---: | ---: | --- |
| 7.2.13 | 4 | 0 | Absent |
| 7.2.15 | 1 | 5 | Loaded partway through |
| 7.3.3 | 0 | 2 | Active |
| 7.3.4 | 0 | 3 | Active |
| 7.3.6 | 7 | 0 | Absent |

The ten rescued packets waited 5 ms, except for one that waited 3 ms. None reached the 50 ms limit.

The last row is the one that matters. In 7.3.6, `btusb.c` [was renamed to `btusb_main.c`](https://github.com/gregkh/linux/blob/v7.3.6/drivers/bluetooth/btusb_main.c). I knew the change was coming in Linux 7.4 and had said so in the README. It arrived earlier, in a stable release, as a prerequisite for another fix.

The fixed module no longer existed for that kernel, and the original took over. That is the behavior I designed, and it is safe. But the failure shows up in the middle of a system update's output, and nobody reads that. The mouse goes back to losing packets, silently.

7.3.6 also brought [a fix for the order of events and data](https://github.com/torvalds/linux/commit/fa96916cfd05ceb1c26af0b2ea73daf5481cad2d) in the same driver. It covers the case where the event has already arrived and the data gets ahead of it inside the driver. In mine, the event hasn't arrived yet, and the seven drops happened with that fix present.

## The right place is the kernel

The same swap has been reported on other adapters, one from Intel and one from Edimax. There is [a discussion on the Linux Bluetooth list](https://lists.openwall.net/linux-kernel/2026/07/31/1885) with another approach: holding the packet in the Bluetooth core rather than in one driver. It's a better place, because it works for any adapter.

The July proposal waited up to 4 ms. Going by my timings, that limit would be tight for the RTL8852BU, and one of the packets waited 12 ms. As of December 25, 2026, the mainline kernel still dropped the packet.

Until that changes, my patch is a workaround with upkeep. Anyone who has the mouse's 2.4 GHz receiver can use it and ignore all of this.

## What was tested

- **Cause:** `btmon` captures show the mouse's question ahead of the connection report, with `force_poll_sync` on and off. The answer appears in none of them.
- **Fix:** Linux 7.2.11 and unmodified BlueZ 5.87, on a single adapter and a single mouse. The count for later boots comes from the kernel log.
- **No capture:** the seven drops on 7.3.6. The log proves the packet was lost and doesn't record what the mouse did next.

I didn't test the Intel and Edimax adapters. The 30-second rule comes from the specification; its link to the freeze is supported by the test, since answering the packet made the problem go away.

## What I'd take to the next project

- **Distrust a fix that leaves the error message in the log.** If the cause is gone, the message should be gone too.
- **Take a round number seriously.** Thirty seconds is rarely a coincidence. Someone waited for an answer and gave up.
- **Capture at the boundary between layers.** BlueZ had no way to log a packet it never received.
- **Wait for a condition, with a deadline.** A fixed delay trades one race for another.
- **Make the fix leave a trace.** It was the count in the log that showed it had disappeared.
- **Say so when the protection goes away.** Falling back to the original safely is good. Falling back without anyone knowing is just the bug again.
