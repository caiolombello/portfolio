---
title: "Restoring isn't undoing: what goes back and what must not"
description: >-
  Orla changes nine parts of KDE with one command and promises a way back. The
  first version of that way back returned the whole tray list and wiped what
  the person had changed since.
author: Caio Barbieri
category: Linux
tags:
  - Linux
  - KDE
  - Python
  - Configuração
date: '2027-02-11'
published: true
coverImage: /images/posts/restaurar-desfazer/capa.webp
---
On Monday, you run a command that changes how your desktop looks. On Wednesday, you add a new icon to the system tray. On Friday, you decide to go back to the old look.

Should Wednesday's icon still be there?

I think so. It has nothing to do with the command. But the simplest way back, keeping a copy before and returning the copy after, removes the icon. The program restored Monday's state. Nobody asked for that.

[Orla](https://github.com/caiolombello/orla-desktop) is my dock and bar project for KDE Plasma. It has an optional script that brings the session closer to macOS in one step, and another command to go back. The problem above was in that second command, in version 0.3.0. The week in the example is made up; the behavior is real, and a test reproduces it.

The project is written with the help of an AI assistant.

## One command, nine changes

The script has three verbs:

```bash
python3 scripts/macos_look.py apply
python3 scripts/macos_look.py status
python3 scripts/macos_look.py restore
```

`apply` touches nine parts: theme, window decoration, Alt+Tab, minimize effect, screen corners, search, clock, notifications and tray. They live in different files, and some only change from inside the running Plasma.

People who try a new look accept the risk because there is a way back. So the way back is part of what the command promises, and deserves the same care as the way in.

## Save what wasn't there too

The first rule is to write down the old value before changing it. The detail is in the keys the person never set. They don't appear in the file, and KDE uses its own default.

If the program saves the default as if it were a choice, going back writes that value to the file. Today it makes no difference. If a future KDE version changes the default, that person is stuck with the old one without having chosen anything.

So Orla reads the user's own file and stores `None` when the key isn't there. On the way back, `None` means delete:

```python
command += ["--file", name, "--group", group, "--key", key]
command += ["--delete"] if value is None else [value]
```

## Applying twice

The second rule protects the copy. Picture running `apply` today and again next week. If every run saves the current state, the second one stores Orla's look as if it were the original, and there is nowhere left to go back to.

The protection fits in one line:

```python
# Keep the first saved state: applying twice must not forget the original.
saved = saved or {"previous": user_values()}
```

The copy is only deleted after the restore. Until then, the first one counts.

The same care shows up when the script gains a new part. Search came later, and people who had already applied the look had a copy without it. In that case, `restore` doesn't touch the search settings, because it doesn't know what they were.

## Return only what's yours

Now the problem from the opening. The Plasma tray keeps lists: items present, hidden, shown and known. To swap KDE's notifications for Orla's, the script changes one item inside them.

Version 0.3.0 saved the four lists and, on the way back, wrote all four as they had been. One item swapped, four lists returned.

The [fix](https://github.com/caiolombello/orla-desktop/pull/188) starts from the lists as they are now and touches only what Orla swapped:

```python
original = previous[key]
items = [item for item in current[key] if item not in (KDE, ORLA)]
for index, item in enumerate(original):
    if item in (KDE, ORLA):
        items.insert(index, item)
```

The old copy is still useful, in another role. It says where the item was, and is no longer the text to paste over everything.

| Situation on the way back | Return the copy | Return only the swap |
| --- | --- | --- |
| Nothing changed since `apply` | Back to the original | Back to the original |
| A new icon was added | The icon disappears | The icon stays |
| An item was hidden later | It shows up again | It stays hidden |

The first row explains why this goes unnoticed. The natural test is to apply, restore and compare, and both versions get it right. The test that tells them apart puts a change in the middle.

## What if someone changes it during the restore?

Reading, computing and writing takes a moment, and in that moment the person may change the tray. The script now sends along what it had read. Inside Plasma, before the first write, it compares every tray with that value. If one changed, none is altered, and the message asks to try again.

It's the same idea as updating a database record with the condition "if it's still the version I read".

## The restore that failed quietly

There was a second defect in 0.3.0. If the tray couldn't be restored, the command moved on and finished with success. The person read that it worked and was left with half the look.

Now it restores what it can, says which parts are pending, exits with code 1 and keeps their copy. Without the copy, a retry would have nothing to start from.

## What's still missing

The rule of returning only what's yours reached the tray, but not everything.

- **The KWin keys go back without asking.** If you apply the look and then pick another Alt+Tab style, `restore` writes the old one over it. I checked with the current code, and that's what happens. The way out would be to compare with the value Orla wrote and, if it's different, leave it alone.
- **Clock, decoration and theme still fail quietly.** The incomplete restore warning covers the tray and the notifications.
- **The fix came after 0.3.0.** When I wrote this text, in December 2026, it was in the main code and hadn't shipped in a release yet.

## What was tested

I ran the tests of the three parts on the current code: 9 for the look, 11 for the notifications and 4 for the tray, all passing. Then I ran the change in the middle test against version 0.3.0, and it failed as expected: the new item was gone.

They use temporary folders and fake tools in place of KDE's. I didn't apply or restore the look in a real session for this post.

## What I'd take to the next project

- **Ask who owns each value on the way back.** If the program didn't write it, it has nothing to restore.
- **Save absence.** "It wasn't configured" is different from "it was the default". That goes for a `values.yaml` too.
- **Protect the first copy.** The second run is the one that ruins the backup.
- **Test with a change in the middle.** There and back with nothing in between approves even the wrong version.
- **Make the failure visible and keep the copy.** An incomplete restore has to be repeatable.
