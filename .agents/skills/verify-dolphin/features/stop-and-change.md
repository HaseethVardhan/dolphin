# Stopping and changing work

The user stops work with the button or in words, or changes what they asked for. Stopped work never answers. Changed work answers once, for the new wish.

## Sub-features

- `button`: Stop ends all of it and takes the line away at once. One of several is stopped in words.
- `words`: "actually stop" does the same.
- `silent`: stopped work never answers.
- `change`: "only easy ones" replaces the work, and one answer comes.
- `status`: "how far are you?" gets an answer from what is really going on.

## How to get to it (user POV)

- The Stop button beside the line.
- A message, in any words.

## Driving it with drive.mjs

Preconditions: none beyond the usual.

- `drive.mjs stop` covers `button` and `silent`.
- `drive.mjs change` covers `change`.
- `eval:routing -- 3 stop` and `eval:routing -- 3 "how far"` cover `words` and `status`.

## Gotchas

- Runs notice within 3 seconds that their work was stopped, so their log lines can come after it.
- `eval:stress` proves `silent` for the moments that a browser cannot hit.
