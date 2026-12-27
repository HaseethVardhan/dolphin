# Notifications

Dolphin tells the user on their phones and in their browsers about reminders, approvals and answers while they do something else.

## Driving it

Put `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` into `server/.env` first (`npx web-push generate-vapid-keys` in `server`), and run `up.sh`. Then `node .agents/skills/verify-dolphin/scripts/notify.mjs`. It takes about a minute.

It uses the real service of Google, so it needs a connection. It proves that they are off until the user turns them on, that a test arrives, that a reply is announced only when nobody looks and without what it says, that a reminder always comes, that a click on it opens the chat in the tab that is there, that a kind can be turned off, and that nothing is left after signing out.

`server/src/notifications/notifications.spec.ts` covers the rest: phones and browsers that are gone, a service that is busy, receipts, addresses that are not a push service, and what a browser reads after decrypting.

## Not covered

- **Real phones.** They need the accounts in [NOTIFICATIONS_SETUP.md](../../../../NOTIFICATIONS_SETUP.md). Then send a test from Settings on each, with the app open, in the background and closed, and tap it each time.
- Safari and Firefox, and an iPhone with Dolphin on its Home Screen. Try the same there by hand.
- The question of the browser itself, which a script cannot answer.
