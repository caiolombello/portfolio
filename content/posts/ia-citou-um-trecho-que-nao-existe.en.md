---
title: 'The AI cited a passage that does not exist: what to do with the sentence?'
description: >-
  Asking a model for sources doesn't guarantee they exist. In FalaTrace, each
  citation is checked against what was sent, and a valid citation still
  doesn't prove the sentence is right.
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
You ask an assistant what was decided in the meeting. It answers:

```text
Ana approved the budget [[s999999]]. Bruno disagreed [[s000002]] [[s000003]].
```

Each marker should lead to a passage of the transcript. `s000002` does. `s000003` wasn't sent, and `s999999` doesn't exist.

The answer looks well supported, with three references in two sentences. The first sentence, precisely the one about money, has no support at all.

The example is synthetic and comes, translated, from the tests of [FalaTrace](https://github.com/caiolombello/falatrace), my meeting notes app for Linux and macOS. You take notes during the conversation, the AI completes them afterwards, and each line it writes points to the moment in the recording. The app is experimental and was written with help from an AI assistant.

## The citation is generated text too

When we ask a model for sources, it writes the source the same way it writes everything else. The format usually comes out right. The number inside it may be made up.

A broken link in an ordinary text is annoying. Here it does worse, because the presence of the reference is what convinces the person not to check.

The good part is that this can be verified without another model. The program knows which passages it sent. If a marker points outside that list, it's false, and a lookup in a map is enough to know.

## Passages with a name of their own

Before sending the transcript, FalaTrace gives each passage an identifier: `s000001`, `s000002` and so on. When the question covers several meetings, the identifier carries the meeting along, as in `m2:s000050`.

The model gets the passages with these names and must use them in its answers. The recording time doesn't come from the model. It returns the identifier, and the program looks up the minute in its own record. That way, a wrong time can't be made up in the answer.

## Tolerate the form, not the content

The model doesn't always follow the requested format. These cases are in the tests, with the expected result:

| The model wrote | The program understands |
| --- | --- |
| `[s000001]` | `[[s000001]]` |
| `[[s000001, s000002]]` | Two separate markers |
| `[S000123; s000002]` | Two separate markers |
| `[s000123 12:03 Ana]` | `[[s000123]]`, with the header ignored |
| `[sic]`, `[x]`, `[12:03]` | Ordinary text, left as it is |

All of this is a difference in writing. The identifier is there, and only one passage matches it.

The delicate case is `[[s000001]]` in a question about several meetings. It doesn't say which one. If only one of the meetings sent has that passage, it's accepted. If two have it, the marker is discarded, because picking the likelier one would be making things up on the model's behalf.

The rule is in a comment in the [code](https://github.com/caiolombello/falatrace/blob/v0.2.0-alpha.23/src/assistant/citations.ts): a marker that points to nothing sent is removed and reported, never repaired by guessing.

## Two places, two answers to the error

What to do with the false marker depends on where it showed up. FalaTrace has two behaviors.

**In the summary, the operation fails.** The summary becomes a file that someone will open weeks later without remembering the meeting. If an item cites a passage that doesn't exist, the whole result is refused:

```typescript
if (cited.segmentIds.some((id) => !ids.has(id))) {
  throw new Error("Summary cited a transcript segment that does not exist");
}
```

**In the conversation, the marker goes and the text stays.** The answer at the start of this post becomes this one:

```text
Ana approved the budget. Bruno disagreed [[s000002]].
```

The removed markers go into a list, alongside the answer.

The choice has a cost that shows in the example. The sentence about the budget is still there, now without a reference. It's more honest than it was with a false source, and it may still be wrong. The reader has to notice the absence. In the current version, the list stays in the answer's data and the screen doesn't show it.

## Where, not whether

The project's documentation sums up the limit in one sentence: [citations prove where, not whether](https://github.com/caiolombello/falatrace/blob/v0.2.0-alpha.23/docs/EVIDENCE-AND-LIMITS.md).

Imagine passage `s000002` is Bruno saying "I don't disagree, I just want to see the deadline". The citation exists, the minute is right, and the sentence "Bruno disagreed" is wrong. The check passes.

What it guarantees is that there's a place to go and listen. That already changes the reviewer's work, which goes from searching an hour of recording to listening to a few seconds. But someone has to click.

Three details help keep this difference visible:

- **An uncertain item asks for review.** The model can mark an item as uncertain, and the whole summary gets the warning.
- **Poor timing is stated.** Some transcripts only have approximate times. That's written down, so nobody trusts an exact second that doesn't exist.
- **What's yours stays yours.** Your notes are kept apart from the AI's lines, and a note the model didn't use shows up in a list instead of disappearing.

## What was tested

For this post I ran the citation tests of version 0.2.0-alpha.23, with 13 cases, and the ones for the evidence and format of summaries, with 36. All passed. They use synthetic data and call no model. They prove that the program treats markers as I described, and don't say how often a model makes up a passage or misunderstands what was said. I didn't measure that.

## What I'd take to the next project

- **Name the sources before sending them.** Without an identifier, checking a citation turns into comparing similar texts.
- **Ask the model only for what it has to choose.** Time, title and link come from the system, starting from the identifier.
- **Accept variations in writing and refuse ambiguity.** Fixing punctuation is safe. Choosing between two sources isn't.
- **Decide on the error by where the text is going.** A stored document can fail as a whole. A conversation can carry on without the marker.
- **Say what the reference guarantees.** A source that exists is the start of the check, not the end.
