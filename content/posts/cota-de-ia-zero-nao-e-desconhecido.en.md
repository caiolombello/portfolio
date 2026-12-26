---
title: 'Zero is not "I don''t know": showing AI quota without making up a number'
description: >-
  A quota meter fails badly when it treats a failed reading as 0%. These are
  the rules I use in QuotaLantern to tell empty, old, unknown and full apart.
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
Picture a ring in your system bar that shows how much of your AI subscription you've used. It's empty. You start a long task.

Empty can mean two things. Either you've used nothing, or the program couldn't read it. The first is great news. The second is no news, drawn the same way.

[QuotaLantern](https://github.com/caiolombello/quotalantern) is my Linux tray app that shows those quotas. The idea came from Peter Steinberger's [CodexBar](https://github.com/steipete/CodexBar), made for macOS. A good part of the code exists so the drawing never says more than the program knows. This post collects the rules.

The app was written with help from an AI assistant. The numbers in the examples are made up.

## Three answers that look like zero

The mistake starts with a line that's common in any language:

```python
percent = response.get("used_percent") or 0
```

It looks careful. If the field didn't come, use zero and move on. But zero is a statement here: "you have your whole quota".

| What happened | What the line above shows | What is true |
| --- | --- | --- |
| The provider answered 0 | 0% used | 0% used |
| The field was renamed | 0% used | Nobody knows |
| The provider returned an error | 0% used | Nobody knows |

The project's rule is that a reading only enters the ring if it's an integer from 0 to 100. The test that protects this tries these values, one at a time:

```python
[None, "invalid", True, float("nan"), float("inf"), -1, 101]
```

Every one of them has to become "unavailable", with an error recorded. `True` is there because, in Python, [a boolean is a kind of integer](https://docs.python.org/3/library/stdtypes.html#boolean-type-bool). `isinstance(True, int)` says yes, and the math would carry on with 1%.

The reverse case matters too. A real 0 has to keep showing as 0%. Distrusting everything would be another way of hiding information.

## A good reading gets old

"35% used" from five minutes ago helps. The same number from yesterday misleads, and it looks sure of itself.

Each reading keeps the time it was taken. After ten minutes without a refresh, it loses its color and stops counting as confirmed. A reading dated in the future, or with no time zone, doesn't count either: if you can't work out its age, you can't call it recent.

The state of a reading is shown with a symbol and a word:

| Mark | Meaning |
| --- | --- |
| `✓ Fresh` | Read within the last ten minutes |
| `◷ Older` or `◷ Stale` | It exists, but no longer confirms anything |
| `? Unknown` | There is no quota data |
| `! Error` | The reading failed |
| `○ Not connected` | The provider was never set up |

In the ring, a provider with no reading gets a dotted stroke, and one with an old reading gets a dashed one. Neither becomes an empty arc. The symbol exists because color alone isn't enough: red and green are the pair many people can't tell apart.

"Not connected" gets its own treatment. Someone who never set up a provider doesn't have a reading problem, so it stays out of the ring.

## Why there is no total

The next natural request is a single number. I have two providers, one at 100% and one at 20%. The average is 60%.

That 60% is useless. On the first, you're stopped. On the second, you have room. Neither is at 60%, and the quota left in one can't be spent on the other.

Windows have the same problem. A five-hour limit and a weekly one measure different things, and adding them doesn't make a quota. For each provider, the app picks **one** window, the most used, and says which one it is.

I got that part right early and got the drawing wrong. Up to alpha.4, the whole ring took the color of the worst reading. With one provider at its limit it turned fully red, and the natural way to read it was "everything is gone". The text next to it said which provider it was. Hardly anyone reads the text next to a red ring.

In [alpha.5](https://github.com/caiolombello/quotalantern/releases/tag/v0.1.0-alpha.5), each provider got its own piece of the ring. The same example now shows one full red stretch and one green stretch that's a fifth full. The app writes the rule next to it: "one segment per provider, never a total or average".

## Money is a different measure

Some providers have no quota. They charge for usage, and the answer comes in money. Those values are shown as currency and never enter the ring, because $12 isn't 12% of anything.

Here "I don't know" gets sneakier, because the answer comes in pages. If the first says $5 and the second fails, the program is holding $5. It's a true number and a false total.

The rules for the total:

- **All pages or no total.** A failure halfway discards the sum.
- **An empty, complete list is zero.** If the provider said there's no spending and no more pages, zero is an answer.
- **An uncertain end is an error.** Without word that the pages are over, the total isn't confirmed.
- **A repeated cursor stops the reading.** If the next page is the same as before, the program doesn't loop or add it twice.
- **Each provider keeps its own unit.** OpenAI reports dollars and Anthropic reports cents. Dividing both by a hundred would make one of them a hundred times smaller.

The difference between the second and third items is the one I care about most. Both receive an empty list. Only one of them knows it ended.

## What was tested

- **Full suite:** I ran the project's 176 tests for this post, on alpha.5, and all of them passed. They use made-up responses, with network, subprocesses and personal files blocked.
- **What that proves:** the app handles those responses the way described here.
- **What it doesn't prove:** that providers still answer in that format. They can change without notice. When they do, the screen is expected to show an error, not 0%.

QuotaLantern is in alpha. The reading rules are in [`presentation.py`](https://github.com/caiolombello/quotalantern/blob/v0.1.0-alpha.5/codexbar_linux/presentation.py), and the odd cases are in [`test_meter_regressions.py`](https://github.com/caiolombello/quotalantern/blob/v0.1.0-alpha.5/tests/test_meter_regressions.py).

## What I'd take to the next project

This applies to any dashboard: disk, queue, budget, alarms.

- **Look for every `or 0` in the code.** Each one is a place where a failure turns into good news.
- **Give the unknown its own drawing.** If it looks like empty, someone will read it as empty.
- **Store the time with the value.** Without it, there's no way to know when to stop believing it.
- **Be suspicious of averages.** They only help when what's left on one side covers what's missing on the other.
- **Test the true zero next to the false ones.** That pair shows whether the program knows the difference.
