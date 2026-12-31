---
title: '79 skills installed and the agent does not open the right one'
description: >-
  With the whole library installed, the list can lose descriptions. A core of 25
  skills plus a hook that searches the rest on each prompt had a similar hit
  rate at a lower cost. What the measurement shows and what it cannot.
author: Caio Barbieri
category: AI and cloud operations
tags:
  - AI agents
  - Claude Code
  - Skills
  - Context
date: '2027-02-01'
published: true
coverImage: /images/posts/skills-sob-demanda/capa.webp
---
An agent gets a short request: create an index on a large Postgres table without blocking the application. The library has a skill for that, `database-migrations`, and it is installed. Even so, the agent may answer from memory and never open the file.

I measured this kind of miss on short requests from different areas. With the whole library installed, the agent opened the expected skill in 17 of 30 runs. In the other 13, the file was on disk and never made it into the answer.

The [library](https://github.com/caiolombello/skills) is mine and has 79 skills. This post explains why installing everything isn't enough, what I put in its place, and how far the numbers let me go.

## The agent chooses from a list

A skill is a folder with a `SKILL.md`: name, description, and instructions. The full text enters the context only when the skill is used. Until then, the model sees a list of names and descriptions and decides from that.

The list has a limit. According to the [Claude Code documentation](https://code.claude.com/docs/en/skills), names always appear, but some descriptions are dropped when the list exceeds a character budget that scales at 1% of the context window. The least used skills lose theirs first.

The size of the library in December 2026:

| Set | Skills | Characters |
| --- | ---: | ---: |
| Names only | 79 | 1,434 |
| Core descriptions | 25 | 5,770 |
| All descriptions | 79 | 17,980 |
| Full text of all skills | 79 | 805,664 |

In a 200,000-token window, 1% is 2,000 tokens, or some 8,000 characters at a rough four per token. The descriptions add up to more than twice that, before counting the skills that ship with the client and with plugins. In a 1-million-token window the budget grows to some 40,000 characters, and this library would fit.

When there is a cut, it hits the case where a skill would help most. A rarely used skill is the first to lose its description, and that is exactly where the model has only a name to go by.

## The options I considered

**Raise the list budget.** Claude Code has a `skillListingBudgetFraction` setting. It avoids the cut, but every conversation then carries the longer list, including those that use no skill at all.

**Keep part of the library as names only.** The `skillOverrides` setting allows it, and the list fits. The model loses the sentence that says when to use each one.

**Write a rule.** One line in the instructions file asking the agent to look for a skill before answering. It is cheap, and it depends on the model complying.

**Install a core and search the rest.** Twenty-five frequently used skills stay on the list. The others remain on disk, and a script searches them on every prompt.

I went with the last one.

## A hook that searches before the model does

The [`UserPromptSubmit`](https://code.claude.com/docs/en/hooks) event runs a command when the person submits a prompt, before the model starts. Whatever the command prints enters the context. The configuration lives in `~/.claude/settings.json`:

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

The [script](https://github.com/caiolombello/skills/blob/main/search-skill-catalog/scripts/find_skill.py) is 281 lines long, uses only the Python standard library, and never touches the network. It reads the `SKILL.md` files, ranks them with BM25, and prints up to three suggestions. One run on my machine took 0.23 s.

Four choices define the design:

- **Weights per field.** A word in the name counts 3; in the description, 2; in the "When to use" section, 1; in the rest of the text, 0.1. Without this, a long skill would win by mentioning everything.
- **Negative sentences are left out.** "Not for Kubernetes" would make the skill show up in Kubernetes requests.
- **A translation table.** The skills are in English and my requests are in Portuguese. "Índice" has to find "index".
- **Silence by default.** Below a minimum score, nothing is printed. Any script error also results in silence, so it never gets in the way of the prompt.

The output has the name, part of the description, and the file path. The agent decides whether to open it.

## What it answers

I ran a few requests straight through the script on my machine, which has the core and a few more skills. They were in Portuguese; these are translations:

| Request | Suggestion |
| --- | --- |
| "I need to create an index on a large postgres table without locking it" | `database-migrations` |
| "the database backup was never restored, how do I test it?" | `disaster-recovery` |
| "the site doesn't show up on Google" | `web-discoverability` |
| "the pods are in CrashLoopBackOff" | `kubectl-workflows`, `karpenter-workflows`, `rtk-token-optimized-cli` |
| "the client complained that the app is slow" | none |
| "record why we chose a queue over a webhook" | none |
| "what is the capital of France?" | none |

The slow app and the queue decision are misses. In the first, the search ranked `performance-optimization` at the top with 3.59 points, and the minimum is 4. The silence that keeps bad suggestions out also muted a good one. In the second, `architecture-decision-records` didn't show up at all: the Portuguese words for "queue" and "chose" aren't in the translation table, and term search doesn't understand paraphrase.

The pods row shows the opposite error. The first suggestion is good, the second is debatable, and the third, a tool for saving tokens, is no help at all.

## The measurement

I used Claude Code 2.1.357 with Sonnet at medium effort, in isolated folders, with short advice requests in Portuguese. A run counts when the agent opens the expected skill, and every expected skill was outside the core. The interval is Wilson's, at 95%.

| Setup | Opened the right skill | Interval |
| --- | ---: | ---: |
| Whole library | 17 of 30 | 39% to 73% |
| Whole library and a rule | 13 of 18 | 49% to 88% |
| Core and hook | 16 of 24 | 47% to 82% |
| Core and a rule | 2 of 12 | 5% to 45% |
| Core and the search skill, no hook or rule | 0 of 6 | 0% to 39% |
| Library with part of it as names only | 1 of 6 | 3% to 56% |
| Library with part of it as names only, and a rule | 6 of 18 | 16% to 56% |

The hook didn't beat the whole library. It was 67% against 57%, with intervals that largely overlap: this sample can't tell them apart. The whole library with a rule landed in the same range.

The contrast is between the versions of the core. Without the hook, the agent almost never went looking for what was missing, whether it had a search skill installed or a rule asking for it. It doesn't know what isn't on the list, and nothing in the request tells it.

What the hook gained was cost: about 20% to 25% less per run than the whole library, across 12 tasks. No setup opened a skill on the trivial control requests.

## What these numbers don't prove

- **There are few runs and a single model.** Another model may read the list differently.
- **The hook changed midway.** Twelve of the 24 runs used an earlier prototype with the same search, and the score adjustment for long prompts came later.
- **The design and some of the tasks grew up together.** On six tasks written after the design was settled, the hook got 6 of 12 and the whole library 4 of 12. Both dropped.
- **I didn't record the cut.** I haven't confirmed which descriptions the client dropped in each run. The list limit would explain the result, but here it is a hypothesis.
- **Opening the skill isn't answering better.** I counted the file being opened and didn't grade the answers.
- **Codex was left out.** The script accepts its event, but I didn't measure it.

On 80 real prompts from one machine, the hook made a suggestion on 13. I didn't review whether they were useful.

## How to tell whether you have the problem

1. Run `/doctor` and `/context` in Claude Code to see how much the skill list takes up and whether descriptions were cut.
2. Pick five rarely used skills and write a request for each one the way you would on a normal day, without naming it.
3. Open a new conversation for each request and note whether the skill was opened.
4. Repeat a few times. A single run misleads: the same setup both hits and misses the same request.

If all five open, change nothing. With a small library the list fits, and the hook would be one more part to maintain.

## What I'd take to the next project

- **Treat the skill list as contested space.** Each new description can push another out of sight.
- **Write the description in the words of the person asking.** It serves both the model and the search.
- **Don't expect the agent to look for what it can't see.** An automatic step ahead of it worked; the written rule almost never did.
- **Let the hint stay quiet.** A bad suggestion takes up context on every prompt.
- **Measure before celebrating.** What showed up here was a similar hit rate at a lower cost.

The configuration and the original table are in the [repository guide](https://github.com/caiolombello/skills/blob/main/search-skill-catalog/references/on-demand-setup.md).
