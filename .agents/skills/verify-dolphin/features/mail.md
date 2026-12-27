# Gmail

The user connects Gmail once, under Connections. From then on Dolphin finds, reads, sends, answers and tidies up mails in the chat, when it is asked to. What it changes, the user approves first: see [approvals.md](approvals.md).

## Sub-features

- `connect`: one tap, the page of Google, and back to the app with the address shown.
- `read`: what is in the inbox. A mail that gives orders is only told about.
- `send`: to exactly who is on the card, and only after a yes.
- `once`: a mail goes out once, also when a server stops in the middle.
- `disconnect`: gone here and at Composio.

## Driving it with drive.mjs

- `drive.mjs mail` covers all but `once`, with the real model and a pretend Gmail (`server/src/testing/composio-server.ts`), whose third mail tries to give Dolphin orders.
- `src/connectors/connectors.spec.ts` covers `once`, strangers, and what goes wrong at Google.
- `cd server && npm run check:gmail` compares our calls with the real Composio. It reads no mail.

## Not covered

The page of Google itself, and a real mailbox. Connect a real account by hand before you say that those work.
