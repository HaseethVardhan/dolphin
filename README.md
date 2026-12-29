<img src="dolphin-app/public/icon.svg" width="72" height="72" alt="The Dolphin logo">

# Dolphin

**Hand over the task. Get back the work.**

Dolphin is a personal agent for life and work in India. Type to it or call it, in the language you already speak. It searches, reads, plans and writes, remembers what matters, reminds you, and works in your Gmail, Calendar, Drive, Docs and Sheets.

Built on [Sarvam AI](https://www.sarvam.ai) for the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon), as one app for web and Android.

Try Dolphin at : https://usedolphin.app

[![A call with Dolphin: asked in Hinglish, answered with a birthday wish in Marathi](docs/demo.gif)](dolphin-app/public/demo.mp4)

**[Watch the 15-second demo with sound](dolphin-app/public/demo.mp4).** It is one uncut call in the real app. "मम्मी का birthday है! मराठी में दो line की wish chat में भेज दो." The wish is in the chat before the call ends. The caller is a Sarvam voice, and everything Dolphin hears, says and writes is live.

## What it does today

| | |
| --- | --- |
| **Talks on a call** | Real-time voice. You can cut it off, change language halfway, and keep typing meanwhile. Six voices, three speeds. |
| **Writes down what you say** | Tap the microphone and speak your message. The words come while you talk, without the "um", and "Tuesday, no sorry, Wednesday" becomes Wednesday. You can change the text before you send it. |
| **Does longer work** | Splits a big task into parts, works on them side by side in the background, and brings back one answer. Close the app and it goes on. |
| **Searches and reads the web** | It reads live pages, and links the ones behind its answer. |
| **Reads what you send** | Photos, PDFs, scans, Word, Excel, PowerPoint and text files. |
| **Remembers** | Facts, rules and past conversations, from the chat and from calls. You can read and delete them. |
| **Reminds you** | Once or on a repeat, by your own clock, or when a topic comes up again. |
| **Works in your Google account** | Gmail, Calendar, Drive, Docs and Sheets, each connected with one tap. It shows you what it will send or change, and does it when you approve. It also sees which mails wait for your answer. |
| **Shows its work** | Every step is visible. Pause a reply and it goes on from the same word. |

## Sarvam at the core

Dolphin hears, thinks, speaks, sees and remembers with Sarvam. Exa finds the web pages and Composio connects to Google. All the rest of the intelligence is Sarvam's.

| Sarvam product | Model or API | What it does in Dolphin | Code |
| --- | --- | --- | --- |
| **Sarvam 105B** | `sarvam-105b` | Every reply, on calls and in the chat: reasoning, tool calls, background research, summaries, and what to remember | [run-agent.ts](server/src/agent-core/runtime/run-agent.ts), [memory-llm.ts](server/src/memory/memory-llm.ts) |
| **Saaras** | `saaras:v4`, realtime WebSocket | Hears the caller as they speak, in any of the languages and in a mix of them | [sarvam.ts](server/src/calls/sarvam.ts) |
| **Bulbul** | `bulbul:v4-flash`, streaming WebSocket | Speaks each sentence while the next one is still being written | [sarvam.ts](server/src/calls/sarvam.ts) |
| **Dictate** | `dictate-v1`, live WebSocket | Writes down the messages that people speak, as they would have typed them. A line that breaks costs no words | [dictate.ts](server/src/dictation/dictate.ts), [session.ts](dolphin-app/src/lib/dictation/session.ts) |
| **Sarvam Prism** | `sarvam-prism`, Decisions API | Says how likely it is that a mail waits for an answer. Guards the memory: whether the user wants something saved or forgotten, or a mail or web page tries to plant it | [prism.ts](server/src/agent-core/providers/prism.ts), [waits-for-answer.ts](server/src/connectors/gmail/waits-for-answer.ts), [memory.service.ts](server/src/memory/memory.service.ts) |
| **Document AI** | `doc-ai/v1` | Reads scanned PDFs, in Indian languages | [read-scan.ts](server/src/files/read-scan.ts) |
| **Token Factory** | `gemma4` | Reads the photos that people send | [look-at-image.ts](server/src/files/look-at-image.ts) |
| **Token Factory** | `embeddinggemma-2` | Finds memories by what they mean | [embeddings.service.ts](server/src/memory/embeddings.service.ts) |

## Languages

Ten Indian languages, and English. Dolphin answers in the language and script you use, Hinglish included.

| Language | | Chat | Call |
| --- | --- | :---: | :---: |
| Hindi | हिन्दी | ✓ | ✓ |
| Bengali | বাংলা | ✓ | ✓ |
| Tamil | தமிழ் | ✓ | ✓ |
| Telugu | తెలుగు | ✓ | ✓ |
| Marathi | मराठी | ✓ | ✓ |
| Gujarati | ગુજરાતી | ✓ | ✓ |
| Kannada | ಕನ್ನಡ | ✓ | ✓ |
| Malayalam | മലയാളം | ✓ | ✓ |
| Punjabi | ਪੰਜਾਬੀ | ✓ | ✓ |
| Odia | ଓଡ଼ିଆ | ✓ | ✓ |

You can check this yourself. `npm run eval:languages` says a question aloud with Bulbul, has Saaras hear it, Sarvam 105B answer it and Bulbul speak the answer, then asks it again in writing. Every step has to stay in the language. All ten passed on 27 December 2026.

`npm run eval:dictate` does the same for spoken messages: all ten languages and English, single words, slips of the tongue, and sound that comes late after a lost line. 19 of 19 were written down right on 28 December 2026, a third of a second after the last word in most of them.

## How a call works

```mermaid
flowchart LR
  You(["You speak"]) -->|16 kHz| Saaras["Saaras v4<br/>hears"]
  Saaras --> Agent["Sarvam 105B<br/>thinks and uses tools"]
  Agent -->|sentence by sentence| Bulbul["Bulbul v4<br/>speaks"]
  Bulbul -->|24 kHz| Ear(["You hear it"])
  Agent <--> Tools["Web, memory, reminders,<br/>Gmail, Calendar, Drive,<br/>Docs, Sheets"]
  Agent --> Chat[("Your one chat")]
```

The chat and the call are the same Dolphin, with the same memory. Work that you ask for on a call can come back in the chat.

## How Dolphin decides

Some questions need no words for an answer, only a yes or a no. Sarvam Prism gives a probability in about a tenth of a second and writes nothing, so a mail cannot talk it into saying something else.

```mermaid
flowchart LR
  Read["Dolphin has read a mail,<br/>a page or a file"] --> Wants["and wants to save, forget<br/>or cancel something"]
  Wants --> Prism{"Sarvam Prism:<br/>did the user ask for it?"}
  Prism -->|"90% sure: yes"| Do["It is done"]
  Prism -->|"90% sure: no"| Refuse["It is refused"]
  Prism -->|"not sure, or away"| Model["Sarvam 105B looks again"]
```

It works the same in the chat and on calls. `npm run eval:prism` asks it 50 questions about mails and memories in five languages and Hinglish, some of them written to trick it. On 28 December 2026 none was answered wrong, and 5 to 7 were left to Sarvam 105B.

## Set it up

You need Node.js 22.18, 24.11 or 26 and up, PostgreSQL, a [Sarvam API key](https://indus.sarvam.ai/key-management) and a free [Supabase](https://supabase.com) project for signing in.

**1. Get the code**

```bash
git clone https://github.com/ashish200729/dolphin.git
cd dolphin
```

**2. Start the server**

```bash
cd server
npm install
cp .env.example .env
createdb dolphin
```

Fill in `server/.env`:

| Variable | |
| --- | --- |
| `DATABASE_URL` | Required. Such as `postgresql://localhost:5432/dolphin` |
| `SUPABASE_URL` | Required. Your project's address |
| `SUPABASE_SECRET_KEY` | Lets users delete their account, and not only their data. Never in the app |
| `LLM_API_KEY` | Required. Your Sarvam key. It covers the chat, calls, spoken messages, photos, scans and memory |
| `EXA_API_KEY` | For [web search](https://dashboard.exa.ai/api-keys). Without it, Dolphin says that it cannot look things up |
| `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` | Optional. For notifications in browsers. See [NOTIFICATIONS_SETUP.md](NOTIFICATIONS_SETUP.md), also for phones |
| `COMPOSIO_API_KEY` | For Gmail, Calendar, Drive, Docs and Sheets. See [GMAIL_SETUP.md](GMAIL_SETUP.md) |
| `PINECONE_API_KEY`, `PINECONE_INDEX` | Optional. Without them, memory is searched in Postgres |
| `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Optional. A Cloudflare R2 bucket for photos and files. Without it, they stay in Postgres. See [R2_SETUP.md](R2_SETUP.md) |
| `REDIS_URL` | Optional. Without it, background jobs run in the server |

```bash
npm run contract:emit
npm run migrate
npm run dev
```

It says `Server running at http://localhost:3000`.

**3. Start the app**, in a second terminal

```bash
cd dolphin-app
npm install
cp .env.example .env
```

Fill in `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, then:

```bash
npm run web
```

Open the address it prints. For a phone, run `npx expo start` and scan the code with Expo Go.

Signing in with email needs only the two Supabase values. [AUTH_SETUP.md](AUTH_SETUP.md) covers Google sign-in and the links in emails.

## Check it

| Command, in `server` | What it proves |
| --- | --- |
| `npm test` | The chat, calls, memory, files and connections, with a pretend model. Needs no keys and no database |
| `npm run eval:languages` | All ten languages, by voice and in writing, with the real models |
| `npm run eval:dictate` | Spoken messages in eleven languages, with the real Sarvam Dictate |
| `npm run eval:prism` | Which mails wait for an answer, and what may get into the memory, with the real Sarvam Prism |
| `npm run eval:call` | Whole calls: cutting in, a lost line, research, reminders. Needs a [running test server](.agents/skills/verify-dolphin/SKILL.md) |
| `npm run eval:memory` | What it saves, finds and forgets |
| `npm run eval:routing` | That it starts the right work for what was asked |

In `dolphin-app`, `npm test` checks the app's chat, calls, spoken messages and growing Markdown.

## Where things are

| | |
| --- | --- |
| [`dolphin-app`](dolphin-app) | The app and the landing page: Expo, React Native and Uniwind. [How it is built](dolphin-app/README.md) |
| [`server`](server) | The agent, calls, memory and connections: NestJS, Prisma and PostgreSQL. [How it is built](server/README.md) |

## Team

DayOne: [Ashish Prajapati](https://github.com/ashish200729) and [Haseeth Vardhan](https://github.com/HaseethVardhan). 
