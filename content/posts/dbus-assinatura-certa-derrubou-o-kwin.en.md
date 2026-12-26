---
title: 'My app opened and the whole session closed: the D-Bus signature was right'
description: >-
  Vozena registered a global shortcut in KDE and could take KWin down. The
  message had the correct type and three numbers missing, and my own test made
  sure it stayed that way.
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
Opening [Vozena](https://github.com/caiolombello/vozena) could close every app in the session.

Vozena is my microphone processing app for Linux. It doesn't touch windows or video. Even so, on a machine with Kubuntu 26.04 and KWin 6.6.6, the compositor crashed twice, on October 21 and 26. The crashes came between 40 ms and 3 s after Vozena opened, with the same message in the journal:

```text
type invalid 0 not a basic type
```

The cause was a list with one number where the other side expected four. The fix took one line. The part worth telling is why nothing warned me earlier: not D-Bus, and not my test, which was passing.

The investigation and the fix were done with help from an AI assistant. The history is in the [pull request for version 0.5.1](https://github.com/caiolombello/vozena/pull/3).

## What a microphone app does inside the compositor

Vozena has a shortcut to mute the microphone from any window, `Meta+Shift+M`. In Plasma, global shortcuts belong to KGlobalAccel, and apps talk to it over D-Bus, the desktop's channel for messages between processes.

In Plasma 6 on Wayland, that service doesn't run on its own. KWin [creates KGlobalAccel inside its own process](https://github.com/KDE/kwin/blob/v6.6.6/src/globalshortcuts.cpp). And KWin is the compositor, the program that draws the screen and that every Wayland window depends on.

So the chain was this:

1. Vozena opens and asks whether the shortcut is free.
2. The question reaches KGlobalAccel, inside KWin.
3. Reading the message aborts the process.
4. KWin goes down and takes the session's apps with it.

An error while registering a shortcut should cost you the shortcut. Here it cost the session, because the service lives in the most important process on the desktop.

## The message was correct and incomplete

Every D-Bus message carries a signature that describes its types. The one for a shortcut is `(ai)`: a structure holding a list of integers. Vozena sent the list with the only number it had, the key combination:

```text
before   [301989965]
after    [301989965, 0, 0, 0]
```

The number is the sum of Qt's codes for Meta, Shift and M. Both versions have the signature `(ai)`, and the bus delivers both. A list of integers can have any length, and [the signature has no way to say "exactly four"](https://dbus.freedesktop.org/doc/dbus-specification.html#type-system).

The four comes from Qt: a shortcut can be a sequence of up to four combinations. On the KDE side, the reading code [looked like this](https://github.com/KDE/kglobalaccel/blob/v6.24.0/src/kglobalshortcutinfo_dbus.cpp):

```cpp
argument.beginArray();
argument >> s1 >> s2 >> s3 >> s4;
```

Four reads in a row, without asking whether the list had ended. By the second one, nothing was left. libdbus treated that as invalid use of the library and aborted the process.

A program built with KDE's own library never hits this, because the function that writes the list pads it with zeros. Vozena doesn't use that library. It builds the call with `busctl`, to avoid carrying one more dependency, and that made the four-number rule my responsibility. I didn't know it existed.

## The test was protecting the bug

I had a test for that call. It checked the arguments one by one:

```python
self.assertEqual(calls[0][9:],
                 ["(ai)s", "1", "301989965", "yeti-voz"])
```

The `"1"` is the length of the list. The test passed because it compared the code with my idea of what the message should be. KDE was the one that knew the right format, and it took no part in the test.

Worse: if someone had fixed the code, that test would have turned red. It had become the bug's bodyguard.

| Test | Question it answers | Would it have found the bug? |
| --- | --- | --- |
| Arguments with a fake `busctl` | Does the code send what I planned? | No |
| Fake reply from KDE | Does the code understand the expected reply? | No |
| Registration in a real KWin | Does the other side accept what I send? | Yes |

The first two are still useful. They're fast and catch accidental changes. They just don't prove the contract is right.

## Reproducing it without killing my own session

The third test has a practical problem: if it fails on the desktop you're using, it closes everything, including the terminal showing the result.

The way out was to run a separate KWin. `kwin_wayland --virtual` starts a compositor with no screen. With its own D-Bus bus and temporary configuration directories, it can't see the real session or the shortcuts saved there.

In that environment, the old version took down KWin 6.6.6 on the first call. With four numbers, the test registers the shortcut, triggers it, deactivates it, and KWin stays up.

It's off by default and only runs with an environment variable, because it needs KDE installed.

## KDE had already fixed it

When I released version 0.5.1, I noted in the pull request that any program sending a short sequence would still crash KWin, and that it was worth telling the project. While checking the code to write this post, I found out the note was late.

On September 3, 2026, almost two months before my fix, KGlobalAccel received [a commit called "Parse QKeySequence from QDBusArgument more carefully"](https://github.com/KDE/kglobalaccel/commit/262cc713ac6444498509170749eb4c5ce2f6c7ae). Its description is one sentence: the input array can be too short. The reader now asks whether the list has ended and fills in zeros:

```cpp
for (int i = 0; i < 4; ++i) {
    if (argument.atEnd()) {
        keys[i] = 0;
    } else {
        argument >> keys[i];
    }
}
```

The fix shipped in KDE Frameworks 6.30. On December 26, 2026, the Ubuntu 26.04 package was still [6.24](https://launchpad.net/ubuntu/+source/kf6-kglobalaccel), without it.

Both sides had to change. The service can't go down because of one client's bad message. And the client can't send a bad message and hope the service copes, because people stay for years on a version without the fix.

## What was tested

- **Original crashes:** two, on the same KWin version and with the same message in the journal.
- **Reproduction:** in a virtual KWin 6.6.6 with its own bus. The old version crashes it; the new one registers, triggers and deactivates the shortcut.
- **Now, for this post:** I ran the shortcut tests on the 0.5.1 code. Six passed, and the one that needs KDE was skipped. I didn't repeat the crash.
- **Not tested:** the old Vozena with KDE Frameworks 6.30. From reading the code, the short list would now be accepted.

If you use Vozena on Plasma 6, update to 0.5.1 or later.

## What I'd take to the next project

- **Treat the signature as the start of the contract.** It gives you the types. Length, order and allowed values live in the code that reads them.
- **Copy what the official client sends.** Capturing one call made by KDE's library would have shown me the three zeros.
- **Ask where a test's expected value came from.** If it came from the same head that wrote the code, it confirms the code and nothing else.
- **Know which process the service runs in.** That decides how much damage a silly mistake does.
- **Look for the fix before reporting the bug.** One look at the file's history would have told me in a minute what I found out two months later.
