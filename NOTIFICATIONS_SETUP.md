# Notifications

Dolphin notifies people of reminders and tasks that are due, of what it needs their approval for, of answers that are ready while they do something else, and, if they want it, of important new mail. It reaches phones through [Expo](https://docs.expo.dev/push-notifications/overview/), and browsers directly.

Nothing here is needed to work on Dolphin. Where something is not set up, the app offers no notifications.

## Browsers: two keys

Make them once, and keep them. With other keys, every browser is only reached again after its user has opened Dolphin. In `server`:

```bash
npx web-push generate-vapid-keys
```

Set both in `server/.env` on your computer, or in `dolphin-server-env` in Parameter Store for the server. The private one stays on the server.

```bash
WEB_PUSH_PUBLIC_KEY=
WEB_PUSH_PRIVATE_KEY=
```

`WEB_APP_URL` tells Google, Apple and Mozilla whose messages these are, so set it in production.

Then run `npm run migrate`, start the server, open **Settings** in the app, turn on **Notifications on this device** and press **Send a test**.

- The website has to be on HTTPS. `localhost` is allowed too.
- The host has to serve `/sw.js` and `/manifest.webmanifest` as they are in `public`, and not cache `sw.js` for long.
- The server needs to reach `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com` and `*.notify.windows.com`.
- **On an iPhone or iPad** a website can notify only once it is on the Home Screen, from iOS 16.4. The settings say so there. That copy of Dolphin has its own sign-in.

## Phones: an Expo project, Firebase and Apple

Expo Go cannot receive them, so the app has to be built. In `dolphin-app`:

1. **Expo.** `npx eas-cli@latest login`, then `npx eas-cli@latest init`. It writes `extra.eas.projectId` into `app.json`. Until that is there, the app asks for nothing.
2. **Android.** Make a project in the [Firebase console](https://console.firebase.google.com) with an Android app called `com.dolphin.dolphin`.
   - Download `google-services.json` into `dolphin-app`, and add `"googleServicesFile": "./google-services.json"` under `android` in `app.json`.
   - Under **Project settings, Service accounts**, generate a private key. Upload it with `npx eas-cli@latest credentials`: Android, Google Service Account, Push Notifications (FCM V1). **Never commit this one.**
3. **iPhone.** It needs a paid Apple Developer account. `npx eas-cli@latest build --platform ios` offers to make the push key. Say yes.
4. Build with `npx eas-cli@latest build`, install it on a real phone, and send yourself a test from **Settings**.

`EXPO_ACCESS_TOKEN` on the server is only needed with Enhanced Security for push notifications in Expo.

## When nothing arrives

| What you see | What it means |
| --- | --- |
| No **Notifications on this device** in Settings | A phone without `projectId`, a simulator, or a server without the two keys |
| "This browser cannot reach its notification service" | Brave has it turned off under Privacy, or a company network blocks it |
| "Sent", and nothing shows | Focus or Do Not Disturb, or the browser is turned off in the settings of the computer |
| `Apple or Google did not take a notification: InvalidCredentials` in the log | The key for Apple or Firebase is missing at Expo or wrong. It shows 15 minutes after sending |
| `status 403` in the log | A browser that was given other keys. It is right again once the user opens Dolphin |
