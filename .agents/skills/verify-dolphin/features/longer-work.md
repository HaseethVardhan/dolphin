# Longer work

The user asks for research, a comparison or a plan. Dolphin says one line, a small line under it says what it is doing, and the chat stays free. About a minute later the answer comes as a message of its own, with links.

## Sub-features

- `line`: one short sentence, and a line with Stop while the work goes on.
- `free`: other questions are answered meanwhile.
- `answer`: one answer, that comes by itself, from its start, with links.
- `hidden`: nothing shows helpers, parts or tools.
- `reload`: the line and the answer survive closing and opening the page.
- `away`: the title of the browser tab says that an answer came.

## How to get to it (user POV)

- Type a request in the chat, on `/chat`.
- Tap a suggestion in an empty chat.

## Driving it with drive.mjs

Preconditions: the server has a working `EXA_API_KEY` with credit.

- `drive.mjs work` covers `line`, `free`, `answer`, `hidden` and `reload`. Look at `work-3-answer.png`: the list shows from its first line, not its last.
- `drive.mjs away` covers `away`.

## Gotchas

- The model decides whether something is longer work. When a flow fails at "one line says", look at the chat: it may have answered at once. `eval:routing` tells how often that happens.
- No answer after 200 s: look for `is tried again` and `429` in the server log. The provider may be busy.
- An answer waits while a reply is being written, and up to 2 minutes while one is paused.
