# Dolphin App

An Expo Router application.

## Getting started

Install dependencies and start the development server:

```bash
npm install
npx expo start
```

Application screens and navigation are in `src/app`.

| Address | Web | iOS and Android |
| --- | --- | --- |
| `/` | Landing page, for everyone | Opens the chat |
| `/chat` | Chat, once signed in | Chat, once signed in |
| `/tasks` | Reminders and tasks: what is coming up, and what is over. They are changed in the chat | Same |
| `/memory` | What Dolphin remembers, to read and delete | Same |
| `/connections` | Gmail, Calendar, Drive, Docs, Sheets, GitHub and LinkedIn, to connect and disconnect, and what is always approved | Same |
| `/settings` | Account, notifications, what is used of the day, voice, light or dark, shortcuts, whether Dolphin moves, and deleting the data or the account | Same |
| `/login` | Sign in, or sign up with `?mode=sign-up` | Same |

A file that ends in `.web.tsx` replaces the file with the same name on the web, and stays out of the
apps. The landing page is `src/components/home-screen.web.tsx` and `src/components/landing`.

- The tasks and replies it shows are real ones, only cut shorter (`tasks.ts`), with the time that they took. To change one, give the
  task to Dolphin and copy what it says. The page says that they are real, so nothing may be made up.
- The examples in the hero are in `examples.ts`: tasks in Gmail, LinkedIn, Calendar, GitHub and Sheets that Dolphin did in
  pretend accounts, with `npm run eval:examples` in `server`. To change one, run it again and copy what it made. Show only
  apps that Dolphin can connect. Before its last step each shows the card that the app would show (`use-example.ts`), in the
  words of `cards.ts` on the server.
- One example comes after the other. They wait while the mouse is on the phone or the hero is out of sight, and stop for good
  when the visitor picks one or presses the pause. With less motion they do not start.
- `overnight.tsx` tells of longer work, which only reads the web. No app of the user may stand there.
- They run on a phone that lies in the sea (`hero-phone.tsx`), which is made of the parts of the app itself. The sea
  lifts it, hides its lower end behind the waves, and says how much of it is dry (`floatAt` in `sea.ts`).
- A task typed there stays in the browser (`src/lib/first-task.ts`) and waits in the message box after
  the visitor has signed in.
- The page is one place, drawn in dots. `halftone.ts` turns shapes into dots, `shapes.ts` has the shapes, `water.ts`
  the colours and the waves, and `swimmer.ts` puts Dolphin into a picture. Draw anything new with these.
- The sea in the hero is `sea.ts`, and what stands behind it is `scenery.ts`: a sun by day, and a moon
  and a lighthouse beam in the dark theme. Beside the phone there is only the light, so that nothing competes with it. The page ends with the same sea at night (`night-shore.tsx`).
- `nightfall.ts` is the night that passes while the page is scrolled past `overnight.tsx`. Its words are blended with
  the picture, so they are dark by day and light by night.
- `dome.ts` shows the voices, and moves with how loud the one that plays is. `plates.ts` has the four small pictures.
- `use-scene.ts` runs a picture while it can be seen. With less motion, each shows one still
  moment. Boats move with `rideAt` in `water.ts`.
- Its headlines are set in Newsreader, which is only for large sizes. Everything else is Instrument Sans.

`npx expo export --platform web` writes each page as HTML to `dist`. Set `EXPO_PUBLIC_SITE_URL` first, so
shared links show `public/og.jpg`. All screens are in one script (`asyncRoutes` in `app.json`): a tab that is
open while a new version goes online would otherwise ask for a screen that is no longer there. The host must serve `/chat` from `chat.html`, the other pages in the
same way, and unknown addresses from `+not-found.html`.

## Chat

Each user has one chat, and the server holds it. The app keeps what the server last said, and shows
the changes it has not confirmed on top. A change that fails is taken away again.

- `src/lib/chat/session.ts` is the chat without any React: sending, pausing, trying again, older
  messages. `use-chat.ts` connects it to the screen, and to the app opening and closing.
- `changes.ts` says what each change does to the chat, and nothing else does.
- `follow.ts` listens to a reply while it is written. It reconnects by itself, and asks once a second
  when a host holds streams back.
- Every request can be sent twice without doing anything twice, because the app picks the ids.
- What the user does is tried for half a minute, which is longer than a deploy takes. When the app is closed meanwhile, it is
  tried again as soon as it is back. A message that still did not get out goes once more by itself, up to ten minutes later.
- A message that did not get through stays with its reason, and can be sent, edited or removed. `kept.ts` keeps it and what is
  typed in the message box on the device, for each user, until they sign out. Two tabs never write over each other.
- When the server says that the day is used up, or that Dolphin rests (`limited` in `errors.ts`), nothing is tried again. The
  words are in `lib/limits.ts`. A 429 or 503 without a code only means "not so fast".
- While nobody sees the tab, the app asks for news once a minute.
- A reply comes as messages do: in bubbles, one after another. `bubbles.ts` splits its text, with a list
  or a quote in the bubble of the words before it, and tables and code on cards of their own.
- Models are fast, and a whole reply is often there within a second. So `use-seated.ts` gives all bubbles
  that are ready their places in one step, the chat is scrolled once, and `cascade.ts` only decides when
  each may be seen. They fade in on the UI thread, in places that no longer move. **Do not animate the
  size or place of a bubble, or of what stands next to it**: on a phone that is what looks broken.
- A long bubble is shown before it is whole and flows on (`reveal.ts`), so nobody waits for it.
- A reply that is longer than the screen stops at the question, to be read from its start (`settle` in
  `thread.tsx`).
- Under the last bubble a small Dolphin says what it is doing (`activity.tsx`). It fades out before a
  bubble takes its place, and never travels. Give a new tool its words in `labels.ts`; what a call is
  about, such as the place, comes from the server, and so does how much text came before it. What it did
  can be looked up beside the reply.
- `src/lib/markdown` reads a reply while it grows. It closes what is half written, so stars, brackets and
  pipes never show, and reads finished blocks only once.
- A reply stays in the chat for good, so nothing a model writes may stop the app. Read Markdown only with
  `read-markdown.ts`, which survives any text. A message that still cannot be drawn shows its bare words (`row-boundary.tsx`), and a
  page that cannot shows `error-screen.tsx`.
- A link whose words name another address than its own says where it really leads (`links.ts`). Pictures in a reply are never loaded.
- Before Dolphin changes something in a connected app, `approval-card.tsx` shows what exactly, with Approve now, Always
  approve and Decline. The server writes what is on it. There is one card at a time, and what was decided stays as one
  line in its place. "Always" says first what it means. Typing something else changes or ends it.
- On other screens Dolphin's name says how far the reply is, and leads back to the chat.
- The round button in the message box is the only control of a reply: send, pause or resume. It stays
  away while there is nothing to do.
- The message box floats over the chat (`components/ui/glass.tsx`: Liquid Glass from iOS 26, frosted on
  the web, a card on Android and older iPhones). In the apps it and the chat move with the keyboard on
  the UI thread, in `components/keyboard`. Do not use `KeyboardAvoidingView` there: the chat would trail behind.
- A message that is sent rises from under the send button and grows to its size, in one soft movement
  with the chat that makes room for it (`take-off.tsx`, with its own version for the web). The marks in
  the menu and the settings flow like liquid (`LiquidPill`).

`npm test` runs the tests of the chat, of growing Markdown, of how Dolphin moves and of the spring that
sent messages rise on.

## Asking the server

- Neither phones nor Supabase give up on a request that gets no answer. So everything goes through `authorized-fetch.ts`, which
  ends with its signal also while the session is renewed, or through `authorizedJson`, which has a time limit of its own.
- The session is kept in parts (`kept-in-parts.ts`), and a new one is written beside the old one. A reader never finds nothing,
  and the app can be closed at any moment. On an iPhone it is forgotten with the app, though the system would keep it.
- Supabase limits how often one address can renew a session, and many phones share one. The app takes that for a lost connection.
  Otherwise Supabase would sign them out.
- Tests of these run on a phone made of a few lines, `src/testing/native.ts`.

## Signing in

- Links in mails carry a hash (`?token_hash=…&type=…&email=…`, see [AUTH_SETUP.md](../AUTH_SETUP.md)). They work in every browser, and only
  once somebody presses the button, because programs that check mails open links too. The app signs out again when the account is not the one
  that the link names. Links from before still work where they were asked for.
- In a browser Google opens in the same tab. A window of its own would be blocked on a slow connection.
- Who opens `/tasks` signed out gets there after signing in (`wanted-screen.ts`). It takes only screens of the app.
- Signing out forgets what is kept on the device: the session, drafts, notifications and who was here.

## Photos and files

A message can have up to 10 photos and files. Dolphin reads photos, PDFs, Word, Excel, PowerPoint and text files.

- **On the web** they can be dropped anywhere in the window, on every screen (`shell/drop-zone.web.tsx`), pasted into
  the message box, or picked with the plus button. **In the apps** the plus button offers Photos, Camera and Files.
- `src/lib/attachments/draft.ts` is what waits in the message box, without any React. Files go to the server as
  soon as they are picked, two at a time. A message that is sent before its files have arrived waits for them, and then goes by itself.
- `prepare.ts` makes every photo a JPEG of at most 2048 pixels on the device, which also takes out where it was taken.
  `pick.ts` opens the pickers. Both have their own version for the web.
- `file-kind.ts` refuses what can never be read before anything is uploaded, and says what to do instead. An old Word
  file and one with a password look the same inside, so its first bytes are looked at too. The server looks at the file
  itself and has the last word, also on how many there can be in a day.
- `pictures.ts` says where a picture in the chat is shown from: the device that sent it already has it. One that the
  user has deleted to make room says so in its place.
- The pickers work in Expo Go. **The apps need a new build for them**, because their permissions are in `app.json`.

## The first minute

`src/components/welcome` greets someone who has never said anything, before their first task: who Dolphin is, their
name, a voice, and on phones whether it may notify them. Then the empty chat greets them by name, and offers Gmail.

- `welcome-gate.tsx` decides who sees it. `welcomed` in the preferences says who has met Dolphin on this device, and a
  user with a chat has met it elsewhere. Whoever typed a task on the landing page goes straight to it.
- The name goes to `PUT /memory/name`, so Dolphin knows it like anything else it was told, and it can be deleted under Memory.
- The system of a phone asks about notifications there, and never before the user knows why. It is left out until the app
  has a project ID of EAS, because no message could arrive. See “Notifications”.
- Keep it this short. What can wait is offered in the chat when it is of use.

## Notifications

[NOTIFICATIONS_SETUP.md](../NOTIFICATIONS_SETUP.md) says how to set them up, and the README of the server when Dolphin sends them.

- `src/lib/notifications/device.ts` is what a phone can do, and `device.web.ts` the same for a browser. Nothing else knows the difference. `use-notifications.ts` is what the screens see.
- `components/shell/attention.tsx` says whether somebody looks at the app, opens the screen that a notification is about, and takes away what they see in the chat now.
- Signing out also takes away those that are shown, so whoever has the device next does not read them.
- Whether **this device** is notified is a choice on the device. **What** the user hears about is kept on the server, for all of them.
- Nobody is asked out of nowhere: only at the welcome on a phone, in Settings, and beside a reminder on the Tasks screen. Browsers block a site for good after a no.
- `public/sw.js` shows them in browsers. It keeps no pages, so nobody ever gets an old version of the app from it. It always shows something, because Safari takes the permission back from a site that does not.
- `public/manifest.webmanifest` lets an iPhone put Dolphin on its Home Screen, without which it shows none of a website.
- A signed-out device gets nothing, also when it was signed out without a connection.
- **The apps need a new build for them**, because their icon and permissions are in `app.json`.

## Keyboard

`src/lib/shortcuts.ts` has all shortcuts there are. ⌘ is Ctrl outside of Apple devices.

| Keys | What they do |
| --- | --- |
| ⌘K | Every screen and command, and closes it again |
| ⌘↵ | Approves the card that is in sight |
| Esc | Pauses the reply, or closes the menu |
| ⌘\ | Opens or closes the menu |

- To add one, add it there and call `useShortcut` where it does its work. The settings list it by itself once it is in `keyboard-card.tsx`. Never use a letter alone: people type here, and screen readers use them.
- ⌘↵ approves only what can be seen, and nothing in the first moment after a card came. A message that is being written goes first.
- Only browsers have them. The apps are not told of the keys of a connected keyboard.

## Voice calls

The button in the empty message box calls Dolphin. The label under Dolphin becomes the call: it grows into a small
pill with the time, Voice, Mute and End, on every screen, and the user goes on typing meanwhile.

- `src/lib/call/session.ts` is the call without any React: it opens the microphone, connects, and calls again
  when the line breaks. Who may speak is decided on the server.
- **A break costs no words.** The app keeps the newest 8 seconds of the microphone (`recent-sound.ts`, in memory only)
  and sends what was said without a line as soon as there is one. Dolphin's voice plays on from what is here, and
  `receivedBytes` in `start` tells the server what to say again. Only the server says `drop`.
- **A dead line says nothing**, so the server beats every 2 seconds. After 6 seconds without any message the app calls
  again. A beat also says how much was heard there. Do not use `bufferedAmount` for that: the apps do not have it, and
  a browser leaves out what waits in the system.
- **At the end the app sends a report** (`report.ts`): what the microphone was set to, how loud it was, how often it
  gave nothing, and how often and how long the line was gone. Numbers only, no sound and no words.
- `call-pill.tsx` is all there is to see of a call, and `morph.tsx` lets the label flow from one size to the next.
- **What Dolphin wants to do in an app opens in the same label** (`call-approval.tsx`), under the controls of the call, and shrinks to what came of it. `use-call-card.ts` takes it from the chat, so it is one question that can be answered in either place. While the call goes on, the chat has only a line for it. A warning stands above the buttons and never scrolls away.
- Dolphin has the voice of Ishita until the user picks another of the six, and how fast it speaks, in Settings or with the Voice button during a call.
  `src/lib/call/voices.ts` has the list, and the server has the same ids in its own `voices.ts`. A new voice needs
  a sample in `assets/voices` too. The choice stays on the device.
- `audio-device.ts` plays and records on phones with `react-native-audio-api`, and `audio.web.ts` in browsers.
  Browsers record at 44.1 or 48 kHz, and `microphone.ts` brings that to the 16 kHz of the server. It filters out
  what is too high for that first, or it comes back as a wrong sound in the voice.
- **A microphone that is off or taken gives no error**, only silence. `deaf.ts` notices 6 seconds of nothing but zeros,
  and the call says that Dolphin cannot hear, with a button that opens the microphone again.
- `audio-device.ts` and `audio.web.ts` ask the device to take Dolphin's voice out of what the microphone hears.
- **After a change to the version of `react-native-audio-api` or its settings in `app.json`, the apps need a new build.**
- **Expo Go does not have that library**, so `audio.ts` loads it only when a call starts, and `sample.ts`
  when a sample is played. Never import it at the top of a file that a screen needs: where it is missing, the
  import alone breaks every screen. In Expo Go `audio-expo-go.ts` does
  the job with `expo-audio`. That cannot listen and speak at once, so the microphone rests while Dolphin speaks,
  and a tap on Dolphin cuts it off. `package.json` keeps `expo-audio` out of the apps we build.
- The same goes for the Android app: as a call its sound would come out of the small speaker at the ear, and as media,
  which is loud, it cannot rely on echo cancellation. And for Chrome on phones that
  cannot do it themselves (`echo.ts`): it takes out the voice of a person in a video call, but not what a page plays.
- Nothing that is said is shown. The chat shows how long the call was, and Dolphin remembers what it was about.
- Google Play asks why the app uses a microphone service: the call goes on while the user looks at another app.

## Speaking a message

The microphone in the message box writes down what the user says. The words come while they speak, lighter as long as they may
still change, and go behind what is there already. ✓ or Enter ends it, and × or Esc forgets it. Nothing is sent by itself.

- `src/lib/dictation/session.ts` is all of it without any React, and `use-dictation.ts` connects it to the message box.
  `components/chat/dictation.tsx` is what can be seen.
- **Sound is kept until it is text**, a minute at most and in memory only. The server says how much of it is written, so after a break
  only the rest goes there again.
- **The voice becomes a wave, and the wave becomes words.** While there are no words, the voice runs through the empty line from the side
  of the microphone (`voice-wave.tsx`, drawn by `wave.ts`), as loud as it is. Then the words flow in from the same side.
- `flow.ts` decides what moves. Speech recognition says a sentence again and again, so only what is new or has changed may move, and a
  word that stays keeps its key. `flowing-words.web.tsx` lets such a word glide to its new place, and melts a sentence over that is
  mostly another, as in Hindi that was first heard in English letters. In the apps words inside a text can only fade.
- **The spoken text stands exactly where the text of the message box does**, with a place as wide as the microphone button beside
  it (`Hearing`). So nothing jumps when it can be edited. Keep both the same.
- With less motion there is no wave, and words only fade in.
- It uses the microphone of the calls (`lib/call/audio.ts`), with the same differences between phones, browsers and Expo Go.
- **Only one thing has the microphone.** A call ends it first (`stopDictation`), or it would turn off the sound of the call when it
  closes. During a call the button is not there. One that is still being opened has to be over before the next begins (`lib/call/in-turn.ts`).
- Without a network it goes on listening for 20 seconds. Only lines that had been fine count as broken (`MOST_BREAKS`).
- Android puts the app out of sight while it asks for the microphone, so leaving counts only after that (`in-sight.ts`).
- It ends when the user goes to another screen, and on phones when the app is out of sight. What was said is kept.
- Before the first time it says where the voice goes. Who has agreed to calls is not asked again.
- The message box is a new one after it. It gets the focus only on a computer and while the chat is in front: somebody who presses Enter on
  another screen would send the message.

## Around every screen

`src/components/shell` stands around the screens in `src/app/(app)`. They stay in place while another
one shows, so the chat keeps its position, its draft and the reply it is following.

- **Dolphin** is at the top. `src/components/dolphin/body.ts` draws a pose as dots, and `swim.ts` decides
  how it moves: it circles while it thinks, swims while it writes, sleeps while a reply is paused, and
  looks around without a connection. It flips when a reply is done, and otherwise does a trick now and
  then, or when it is tapped. In the apps both run on the UI thread, so every function they call needs
  `'worklet'`.
- **The menu** is only words in the margin from 1210px, where it can stay open without asking to be
  looked at. Below that it lies on a card over the chat (frosted on the web), and below 768px it is a
  whole screen that follows a finger from the left. What scrolls sideways itself, such as wide code, goes
  first (`SideScroller`).
- `src/lib/preferences.ts` keeps the choices from the settings on the device. Only the agreement to calls is for each user: somebody
  else's yes is none.
- `announcer.tsx` tells screen readers of replies and questions, on every screen, and not during a call.
- What loads shows `Waiting`, which says so in words after four seconds. What went wrong gets its button from `ErrorAction`.

To add a screen, put it in `src/app/(app)`, list it in its `_layout.tsx` and in `shell/sections.ts`.

## Styling

Styles use [Uniwind](https://docs.uniwind.dev), which runs Tailwind CSS v4 on iOS, Android and web.

- Colours, corners, shadows and easing are in `src/global.css`, with each colour once for light and
  once for dark. Use classes such as `bg-card` and `text-foreground` instead of colour values.
- Build screens from the components in `src/components/ui`. They add no UI or icon library.
- Icons are drawn on a 16px grid with one 1.5px line, in `icon-paths.ts`. Draw a new one the same way.
- Buttons are flat pills, or circles when they hold only an icon. Fields have a 10px corner.
- `motion.tsx` holds the movements that are used in more than one place: `Appear`, `Swap`, `Reveal`,
  `Press`, `LiquidPill` and `TravelDot`.
  Movement answers a touch or explains a change, and all of it stops when someone prefers less motion.
  The landing page's own is in `landing.css`.
- An error has a title that says what happened and advice that says what to do (`Message`).
- Write full class names. Tailwind cannot find names that are put together at runtime.
- In shared components, start hover, focus-visible, transition and reduced motion classes with `web:`.
  Native ignores the media query and would apply them all the time.
- `text-muted-foreground` is too light for small text on the background. Use it on cards, for icons, or
  from 24px up. Use `text-soft-foreground` elsewhere.

`src/uniwind-types.d.ts` is generated by Metro. Commit it when the themes change.

Uniwind plugs into Metro, so its version is pinned. Before an Expo upgrade, check that Uniwind supports
the new SDK.

## Landing page

It claims only what Dolphin does today. When the agent learns something new, add it to `what-it-has.tsx`
or `in-charge.tsx`, and take it out of the answer to “What can it not do yet?” in `questions.tsx`. The
painting beside the sign-in form is CC0 from the Cleveland Museum of Art, and the footer credits it. The font is Instrument Sans, under the licence in `public/fonts/OFL.txt`.
