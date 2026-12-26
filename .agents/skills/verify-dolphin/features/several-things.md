# Several things at once

One message asks for things that have nothing to do with each other. All go on at the same time behind one line, "Working on 3 things", and each gets its own answer.

## Sub-features

- `split`: one job for each thing, and one line for all of them.
- `apart`: one answer for each thing, about that thing only.
- `whole`: what serves one decision, such as a trip with its hotel and food, stays one piece of work.
- `most`: no more than 5 at a time. Dolphin says so.

## How to get to it (user POV)

- One message that asks for several things.
- Several messages, one after another, while earlier work goes on.

## Driving it with drive.mjs

Preconditions: none beyond the usual.

- `drive.mjs several` covers `split` and `apart` with three things in one message.
- `eval:routing -- 3 three` and `eval:routing -- 3 "trip with parts"` cover `split` and `whole` in more ways, without searching.
- `src/jobs/jobs.spec.ts`, "takes on five things at a time", covers `most`.

## Gotchas

- Up to 12 subtasks share 6 places and 42 model requests a minute, so three answers can take 2 to 3 minutes.
- Answers come in the order in which they are done.
