---
title: 'One warning per discharge: what a battery alert teaches about alerts'
description: >-
  Comparing the battery with 20% takes one line. Warning exactly once, without
  repeating or losing the warning, takes hysteresis, memory and knowing whether
  the message arrived.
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
The mouse is at 20% battery. The program warns you. Half a minute later, the reading says 21%. Another half minute, 20% again.

Is that two warnings or one?

For the person using the mouse, it's one. The battery is running out and they already know. For code that only compares the number with the limit, it's two, and it can be ten by the end of the afternoon.

[PeriGauge](https://github.com/caiolombello/perigauge) is my battery monitor for mice, keyboards and earbuds on Linux. It reads the devices every 30 seconds and warns at 20%, 10% and 5%. Comparing with the limit was the easy part. The rest of the warning code answers four questions that apply to any alert, including the ones in production.

The program was written with help from an AI assistant. The reading sequences below come from the tests, not from measurements of a device.

## When is the problem over?

The start of an alert is clear: the battery reached 20%. The end is what still needs defining. If the end is "went above 20%", a reading that wobbles closes and reopens the alert forever.

The solution is called hysteresis: the exit point sits far from the entry point. The 20% warning can only repeat after the battery reaches 25%, or after the device goes on the charger.

| Consecutive readings | Warnings | Why |
| --- | ---: | --- |
| 21, 20, 21, 22, 20, 24, 19 | 1 | It wobbled near the limit without recovering |
| 18, 26, 19 | 2 | It passed 25, so the second drop is new |
| 9, charger at 12, 9 | 2 | Charging ends the cycle, even a short one |

In Rust, the rule is one condition:

```rust
if percent >= threshold(policy, announced)
    .saturating_add(policy.hysteresis)
{
    memory.announced = current.filter(|s| *s < announced);
}
```

The last line handles a partial recovery. If the critical warning at 10% went out and the battery climbed to 16%, the critical one can fire again, but the 20% one still counts as given. Things got better by one step, not two.

Server alerts have the same problem and a similar tool. In Prometheus, [`keep_firing_for`](https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/) keeps an alert active for a while after the condition clears, so it doesn't close and open with every wobble. PeriGauge uses distance and Prometheus uses time.

## What has already been said?

With three limits, another question shows up. The battery went from 20% to 10%. Is that the same problem or a new one?

I treated it as the same problem, getting worse. The program keeps the highest severity announced during the discharge and only speaks again if it goes up. A whole discharge, `50, 20, 19, 10, 9, 5, 4`, produces three warnings.

If the first reading of the day is already 8%, only the critical warning goes out. The 20% one doesn't come first just to complete the sequence, because it would say nothing new.

That memory is kept on disk. Without it, every restart of the service would forget what it had said, and restarting would become a way to repeat alerts.

The bubble on the screen follows the same idea. The program keeps the notification's number and asks the desktop to [replace the previous one](https://specifications.freedesktop.org/notification/latest/protocol.html). The 10% warning takes the place of the 20% one, so the two don't pile up.

## Does the reading deserve an alert?

Not every number received is worth a warning. PeriGauge stays quiet when:

- **the device isn't present;**
- **the reading is old**, and the device may have been charged since;
- **there is no reading;**
- **the percentage is an estimate.**

The last case comes from some Logitech devices, which report only the battery voltage. The program turns voltage into a percentage using a typical curve. The result is good enough to draw a gauge. It isn't good enough to interrupt someone: a generic curve can be off by several points, and the 5% warning would state something nobody measured.

There is one exception that makes sense. If the device itself reports "low level" or "critical level", the warning goes out. That call belongs to whoever knows the battery.

## Did the warning arrive?

This is the easiest question to forget. The code decides to warn, marks it as warned and sends it. If sending fails, the memory says the person knows, and they don't.

Order matters. In PeriGauge, the decision works on a copy of the memory. The copy only becomes the official memory if the desktop confirms it received the message:

```rust
match sender(&message(device, alert, pt), candidate.notification_id) {
    Ok(id) => {
        candidate.notification_id = id;
        memory.insert(device.id.clone(), candidate);
    }
    Err(error) => eprintln!("perigauge: {}: {error}", device.id),
}
```

If the notification service wasn't ready, as can happen right after login, the warning is still owed. On the next reading, the program tries again.

That creates a small risk in the other direction. If the notification appears and the program crashes before saving, it can appear again. Between repeating a battery warning and losing the last one before the keyboard shuts down, I'd rather repeat it.

The confirmation has a limit too. It says the desktop accepted the message. It doesn't say anyone read it, and "do not disturb" is still in charge.

## What was tested

- **Warning rules:** I ran the ten tests for this part for this post, and all of them passed. They cover the sequences in the table, a first reading that's already low, the estimated reading and the delivery that fails.
- **Real devices:** the project records readings on a Keychron M6, a Logitech MX Keys over Bluetooth and Galaxy Buds3 Pro. The [compatibility table](https://github.com/caiolombello/perigauge/blob/main/docs/COMPATIBILITY.md) separates what was seen on hardware from what only passed in tests.
- **Still to check:** a full charge cycle with real warnings on the MX Keys. The Logitech receivers are also pending.

PeriGauge is in alpha. The warning code is in [`notify.rs`](https://github.com/caiolombello/perigauge/blob/v0.1.0-alpha.3/src/notify.rs).

## What I'd take to the next project

Before creating an alert, for a battery or for a database, I'd answer these in writing:

1. **When does it start and when does it end?** If it's the same number, it will flap.
2. **What makes it fire again?** Getting worse is a good reason. Staying the same usually isn't.
3. **Is the reading recent and measured?** An alert about old data spends the trust the next ones need.
4. **How do I know it arrived?** Marking it as sent before sending is the simplest way to lose an alert.
5. **What happens after a restart?** Repeating everything and forgetting everything are the two bad defaults.
