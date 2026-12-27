# Approving what Dolphin does

Before Dolphin sends, adds, changes or deletes anything in a connected app, a card in the chat shows exactly what. The user approves it now or always, or declines.

## Sub-features

- `ask`: the card has who, what and the whole text. Nothing is done yet, and the card is there after a reload.
- `change`: typing something else takes the card away, and brings a new one with the change in it.
- `decline`: nothing is done, and Dolphin does not ask for the same again.
- `approve`: done once, and one line in the chat says so.
- `always`: says first what it means. From then on that kind of thing is done without asking, until the switch under Connections is turned off. Mail to somebody whom the user has not named is asked about all the same.

## Driving it with drive.mjs

- `drive.mjs approve` covers all of these with the real model and a pretend Gmail. `drive.mjs mail` approves an answer and an archived mail on the way.
- `server/src/approvals/approvals.spec.ts` covers what a browser cannot: two taps at once, a server that dies in the middle, another account, someone new in the conversation, a day without an answer.
- `server/src/approvals/cards.spec.ts` checks that every tool that changes something has a question of its own.

- `server/src/calls/call-approvals.spec.ts` covers the same on a voice call. See [voice-calls.md](voice-calls.md).

## Not covered

Real accounts, and the push message on a real phone.
