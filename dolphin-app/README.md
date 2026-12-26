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
| `/tasks`, `/memory`, `/connections` | What each will do. None of them works yet | Same |
| `/settings` | Account, light or dark, and whether Dolphin moves | Same |
| `/login` | Sign in, or sign up with `?mode=sign-up` | Same |

A file that ends in `.web.tsx` replaces the file with the same name on the web, and stays out of the
apps. The landing page is `src/components/home-screen.web.tsx` and `src/components/landing`.

`npx expo export --platform web` writes each page as HTML to `dist`. Set `EXPO_PUBLIC_SITE_URL` first, so
shared links show `public/og.jpg`. The host must serve `/chat` from `chat.html`, the other pages in the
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
- The round button in the message box is the only control of a reply: send, pause or resume. It stays
  away while there is nothing to do.
- The message box floats over the chat (`components/ui/glass.tsx`: Liquid Glass from iOS 26, frosted on
  the web, a card on Android and older iPhones). In the apps it and the chat move with the keyboard on the UI thread, in
  `components/keyboard`. Do not use `KeyboardAvoidingView` there: the chat would trail behind.
- A message that is sent rises from under the send button and grows to its size, in one soft movement
  with the chat that makes room for it (`take-off.tsx`, with its own version for the web). The marks in
  the menu and the settings flow like liquid (`LiquidPill`).

`npm test` runs the tests of the chat, of how Dolphin moves and of the spring that sent messages rise on.

## Around every screen

`src/components/shell` stands around the screens in `src/app/(app)`. They stay in place while another
one shows, so the chat keeps its position, its draft and the reply it is following.

- **Dolphin** is at the top. `src/components/dolphin/body.ts` draws a pose as dots, and `swim.ts` decides
  how it moves: it circles while it thinks, swims while it writes, sleeps while a reply is paused, and
  looks around without a connection. It flips when a reply is done, and otherwise does a trick now and
  then, or when it is tapped. In the apps both run on the UI thread, so every function they call needs
  `'worklet'`.
- **The menu** is only words in the margin from 1210px, where it can stay open without asking to be
  looked at. Below that it lies on glass over the chat, and below 768px it is a whole screen that
  follows a finger from the left.
- `src/lib/preferences.ts` keeps the choices from the settings on the device.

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

It claims only what Dolphin does today. When the agent learns something new, move it from `NEXT` to
`TODAY` in `what-is-next.tsx`. The paintings are CC0 from the Cleveland Museum of Art, and the footer
credits them. The font is Instrument Sans, under the licence in `public/fonts/OFL.txt`.
