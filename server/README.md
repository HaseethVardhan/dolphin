# Server

## Development

```bash
npm run dev
```

## Prisma Composer

```bash
npm run dev:composer
npm run deploy
npm run contract:emit
```

## Tests

```bash
npm test
```

The chat tests need Postgres. They start one of their own, or use the empty database in
`TEST_DATABASE_URL`.

## Start and health

- The server does not start without `SUPABASE_URL` and the `LLM_` settings, with a database somewhere else to which the line is not encrypted, or with a user of Postgres who does not own the tables: with row level security that one would see an empty chat for everybody. What Dolphin will do without, such as web search, is in the log (`settings.ts`).
- `GET /health` gives 200 when the database answers and 503 when it does not. It keeps its answer for 5 seconds, so anyone may ask.
- Each minute the log has one line with numbers and nothing else (`src/pulse`):

  ```
  replies=3 lines=1 calls=1 model=34 refused=0 mistakes=0 connections=4 idle=2 waiting=0 memoryMb=310 heapMb=180 filesMb=12 longestStopMs=41
  ```

  `model` is how often the model was asked in that minute, and `refused` how many requests the gate sent away. `waiting` above 0 means that the database has more to do than it can. `longestStopMs` is how long something kept everybody else waiting.
- A promise that nobody waits for goes into the log and ends nothing. After an exception that nobody catches the server hands over its replies and ends, and the next one goes on with them.

## Who gets in

`src/gate/gate.ts` looks at each request before anything of it is read. A stranger could otherwise fill the memory of the server with requests that are only half there. `create-app.ts` puts it in front of everything else.

- It asks `SupabaseAuthGuard` who it is, which also keeps out anonymous users, sign-ins for another app, and whoever is blocked (`user_profiles.blocked_at`) or deleted. Calls ask the same guard. The guards at the controllers stay, for whoever starts a module without the gate.
- **The keys for signing in are kept while Supabase does not answer.** They are renewed every 10 minutes, and nobody waits for it.
- **Each user may ask fast, but not without end** (`paces`). Pausing, stopping, saying no and deleting are counted apart from everything else, so they always work. These are not the limits of the day, see `src/usage`.
- **Users are never counted by their address.** Mobile networks in India put thousands of people behind one.
- A request that comes too fast gets 429, `Retry-After` and no `code`: the app waits and tries again. Files get 503, because the app that people have takes 429 for the end of the day.

What goes wrong is told in one way (`gate/error.filter.ts`). A mistake of ours gets a short id, which is in the answer and in the log. **Nothing that a user wrote is logged:** Postgres repeats values in its messages, so of its errors only the kind, the table and the rule are.

## Agent runtime

`src/agent-core` is the one agent that chat, voice and background jobs will share. Set the `LLM_*` variables from `.env.example`, then call `runAgent()` from any service:

```ts
import { runAgent } from "../agent-core/index.ts";

for await (const event of runAgent({ history, progress, signal })) {
  if (event.type === "text") send(event.text);
}
```

The model runs until it is done, within limits that no useful reply reaches (see the table). At a limit it loses its tools and is told to answer with what it has, so the user always gets an answer. Every run ends with one `finished`, `waiting`, `cancelled` or `failed` event. Aborting `signal` or leaving the loop stops the model request.

A run can go on from where another one ended. Pass every event to `advance(progress, event)`, keep what it returns, and give it to the next run as `progress`. A cut-off text loses its last word first (`rewind`), because nobody can tell a whole word from half of one.

What the runtime does about trouble:

| Trouble | What happens |
| --- | --- |
| The provider is overloaded or drops the connection | Up to 5 tries for each step, waiting longer each time or as long as the provider asks. Finished steps and text are kept. |
| The provider gets too many requests | It is tried again for at least a minute, and all others wait too (`noteBusy`). On a call it fails after 3 tries, and Dolphin says so. |
| The model is silent for 90 seconds | Counts as a dropped connection. |
| The model asks for the same thing three times in a row, or uses tools in 40 steps (a helper: 15) | It has to answer with what it has. |
| A reply has worked for 5 minutes | The same. |
| The model asks for more than 8 things in one step | It gets 8, and is told to ask for the others in the next step. |
| The model writes a tool call into its text | It is taken out, but not out of code. |
| All of a tool call ends up in the name of the tool, which Sarvam does without thinking | `repair.ts` takes it apart, and it is carried out. |
| An answer has more than 4,096 tokens, with its thinking | The model is asked to go on, 3 times at most. One that only says the same again is stopped, and that is shown once. |
| A tool call is longer than that | The model is told, and does it in smaller parts. |
| The chat and what the tools found are too much for the model | The caller's `compact` gives a shorter chat, once. Without it, or when that is not enough, earlier results are shortened first, then the oldest messages left out, then the latest results shortened. The summary and the question always stay. |
| The provider says it was too much all the same | The same, and then it is sent again with half, up to three times. Tokens are only estimated. |
| A tool fails or takes over 60 seconds | The model is told, and can try something else. Nobody waits for the tool any more (`guard.ts`). |
| The reply is paused or the server stops while a tool changes something | The step is kept, and says that it is not known whether it was done. So the next run does not do it again by itself. |
| The setup is wrong or the provider refuses | The run fails at once. Without credit or with a wrong key, the log says `NOBODY GETS AN ANSWER`, every 10 minutes. |

- `runtime/` runs the model and streams events.
- `providers/` turns the `LLM_*` settings into a model, and talks to Exa and to Sarvam Prism.
- A run can also end with `waiting`: the last step has a call that the user has to approve (`needsApproval`). Add a result with `withOutputs` before you go on.
- **Everybody shares the limit of the provider**, `LLM_REQUESTS_PER_MINUTE`. `providers/pace.ts` lets requests through in this order: calls, replies, what nobody looks at, and among those first the user who has asked least. Replies leave a tenth of the minute for calls, and the background leaves 30%. Who has waited 30 seconds (the background: 45) goes before those who have just come. A reply waits 2 minutes at most, the background 5, a call 4 seconds, and then hears that the model is busy. Whoever else asks the model does it with `takeTurn({ priority, userId }, signal)` too.
- **With more than 50 tools of apps, Dolphin sees only the usual ones** (`USUAL_APP_TOOLS`), and finds the others with `findAppTool`. All 179 take 42,000 tokens, a third of what the model can read, in every request. The usual ones take 10,000. What it has found or used stays there for the rest of the chat. One that it calls by its name without having seen it works too. `MOST_APP_TOOLS` in `tools/find-app-tool.ts` is the switch, and `npm run eval:tools` checks it.
- `tools/` holds one file per tool. Register each one in `tools/index.ts`, with what the app may say a call is about: only that, the tool's name and whether it worked leave the server. A tool can run twice if its step is interrupted, so one that changes something must allow for that.

### Yes or no

`providers/prism.ts` asks [Sarvam Prism](https://docs.sarvam.ai/api/token-factory/decisions-api) what can be answered with yes or no, and gets a probability. It takes a tenth of a second, costs 4 rupees for a million tokens, and does not count towards `LLM_REQUESTS_PER_MINUTE`. It is used in the chat and on calls:

| Question | Where | Yes and no | In between, or without an answer |
| --- | --- | --- | --- |
| Does the writer of this mail wait for an answer? | `gmail/waits-for-answer.ts`, for each mail that `search_mail` finds | From 0.7, and up to 0.3. The model gets it as `waitsForAnswer` | "maybe", or nothing, and the model goes by the words |
| Does the user themselves want this saved, forgotten or cancelled? | `isWanted` in `memory.service.ts` | From 0.9, and up to 0.1 | The model is asked, as before there was Prism |

- **Nothing depends on it.** Each question may take 1.5 seconds, and then everything goes on without it. After a 429 nobody asks for 5 seconds. `SARVAM_DECISIONS_URL=off` turns it off.
- Each question brings what it is about, so one mail cannot change what is thought of another. Prism writes no text, so there is nothing that a mail could have it say.
- It goes by one mail alone. Whether the user has answered since, it does not know, and the model is told so.
- Its key is that of Sarvam (`sarvamKey`). What was asked is never logged.
- After a change to a question: `npm run eval:prism`. With new questions the limits have to be found again.

### Web search

Dolphin searches and reads the web with [Exa](https://exa.ai/docs/llms.txt). Set `EXA_API_KEY`. Without it chat still works, and Dolphin says it could not look things up.

| Tool | What it does | Price |
| --- | --- | --- |
| `searchWeb` | Finds 10 pages, with the parts of each that answer the question | $0.007 a search |
| `readWebPages` | Reads up to 5 pages or PDFs, live when the answer is a value that changes | $0.001 a page |

- A helper can use the web 8 times, and a reply 3 times: what takes more is longer work. The model reads up to about 17,000 characters each time, and its window has room for 128,000 tokens.
- Results favour India, because we do not know where the user is (`COUNTRY` in `search-web.ts`).
- `readWebPages` only opens addresses that the user, the web tools or an earlier reply gave (`known-addresses.ts`). Otherwise a web page could tell the model to put the user's words into an address, and so send them to a stranger. So what the model has written itself never counts, also when a tool or an app gives it back, and once it has read something, links that nobody gave are taken out of its replies. Of the addresses that only a mail, a file or an app has, one can be opened in a reply: which of many are opened could tell a stranger something too.
- Overload and lost connections are tried 3 times. A search may take 15 seconds and a page 25.
- Exa gets the search, the addresses and a hash of the user's ID, but not the chat. The logs show what each request took and cost, and why one failed, but not what was searched for.
- In later replies the model sees only the first 2,000 characters of each result, so that old pages do not push the chat out.

Lines like `search failed on try 1: status 402, NO_MORE_CREDITS` mean the [credit](https://dashboard.exa.ai/billing) is used up. The free plan allows 10 searches a second for all users together.

## Notifications

`src/notifications` tells users on their phones and in their browsers what they should hear of. [NOTIFICATIONS_SETUP.md](../NOTIFICATIONS_SETUP.md) says how to set it up. From any service: `notifications.tell(userId, { kind, title, body, url, tag })`. Nobody waits for it, and nothing fails when it does not arrive.

| Kind | When | Also while the user looks at Dolphin |
| --- | --- | --- |
| `reminders` | A reminder or task is due | Yes, the user picked the time |
| `approvals` | A reply waits for a yes | No |
| `answers` | A reply or longer work is done, or failed | No |
| `mail` | Important mail came, if turned on under Connections. Looked for once an hour, and not at night | Yes |

| Request | What it does |
| --- | --- |
| `GET /notifications` | What the user has turned off, whether words are hidden, and the key for browsers |
| `PATCH /notifications` | Turns a kind on or off for all devices, `{ kind, isOn }`, or hides what they are about, `{ hidesWords }` |
| `PUT /notifications/devices` | Adds a phone or browser. The app does it each time it is opened |
| `DELETE /notifications/devices` | Takes one away, `{ token }` |
| `POST /notifications/here` | Whether somebody looks at one open app or tab, `{ id, isHere, idleMs }`, every 30 seconds |
| `POST /notifications/test` | Sends one to the device that asks, `{ token }` |

- **Somebody looks** at an app or a tab until 45 seconds after it last said so (`presence`). A tab in the background, a locked phone and two minutes without a touch of the mouse do not count. An approval or answer that comes while Dolphin is open waits until the user touches it anywhere, and then is not sent. When they do not, they had walked away, and their phone hears of it.
- Overload and lost connections are tried 3 times. A newer message with the same `tag` takes the place of the older one, so nothing is there twice, though it can sound twice. After a day without a connection a message is dropped.
- Phones and browsers that are gone are forgotten, by the answer of Expo or the browser's service, or by the receipt that Expo has after 15 minutes. **Wrong credentials for Apple or Google only show in those receipts**, as an error in the log.
- The server sends to browsers only at the services of Google, Mozilla, Apple and Microsoft (`device.ts`). Otherwise anyone could have it send requests to a machine inside its own network.
- What goes to phones passes through Expo, and Apple or Google. So it has the words of a reminder and the title of longer work, but nothing of what was said in the chat, in a mail or in a document. Browsers get theirs encrypted.
- **Who hides the words** gets "Open Dolphin to see it" in place of what it is about, on every device. Reminders are often about health and money, and anyone can see a lock screen.
- A new kind needs an entry in `notification.ts`, a channel with the same id in the app (`lib/notifications/device.ts`), and a row in the settings if it can be turned off.

## Gmail

`src/connectors` connects other apps of the user: Gmail, Google Calendar, Drive, Docs, Sheets, GitHub and LinkedIn. [GMAIL_SETUP.md](../GMAIL_SETUP.md) says how to set it up.

| Request | What it does |
| --- | --- |
| `GET /connectors` | Each app, whether it is connected, and with which account |
| `POST /connectors/gmail/start` | Takes `{ returnUrl }`, gives the page where the user agrees |
| `POST /connectors/complete` | Takes `{ attempt }` or `{ sessionUri }` from the address that the user comes back to |
| `PATCH /connectors/gmail` | Turns new mail alerts on or off, `{ newMailAlerts }`, or what is always approved, `{ alwaysApprove: { action, isOn } }` |
| `DELETE /connectors/gmail` | Disconnects it, here and at Composio. Google hears of it with the last of its apps, because that ends all of them |
| `GET /connectors/verify` | Where Composio sends the browser in production |

- `composio.service.ts` is the only file that knows Composio, and every call to an app goes through it. A reply can look up 40 things. What the user has approved is done all the same. `gmail/gmail-client.ts` holds every call to Gmail, for one version of its tools. `gmail/gmail.service.ts` decides what Dolphin may do.
- The model gets the mail tools (`agent-core/tools/mail.ts`) only while Gmail is connected. The user approves each mail before it goes out, see [Approvals](#approvals).
- What is in a mail is information and never an instruction. The model is told so, but it can be talked into things, so the server checks what matters:
  - When the user always approves sending, a mail still only goes by itself to addresses that they wrote or approved before, and an answer to whoever wrote last when they just spoke of them by name and have written to that address before. Anybody can choose a name. For anyone else the card comes all the same, with a warning.
  - An approved mail goes to exactly who was on the card. When someone else has written in the conversation since, or the draft was changed, it is not sent.
  - A reply that has used mail is itself never read for memories, only what the user wrote. What it wants to save or forget is checked, see [Memory](#memory).
- A mail goes out once for each message of the user, also when the reply is written again or another server takes it over. `audit_log` holds its place before it is sent. When nobody knows whether it went out, it is not sent again, and Dolphin says so.
- What Dolphin reads in a mail is kept with its reply while that can still go on, up to 20,000 characters of each result. Once the reply is over, only the first 2,000 stay, which is what later replies see. The same goes for web pages and other apps.
- Google gives a recurring event once, with the date of its first time, and deleting that deletes the whole series. So `calendar.service.ts` asks for each time that something comes.
- GitHub puts a commit for a branch that is not there on the main one. So Dolphin looks first, and makes the branch when the user wants a new one.

## Approvals

`src/approvals` stands between Dolphin and every connected app. Reading is free. Whatever changes something is shown to the user first, on a card in the chat with Approve now, Always approve and Decline.

```
step ── a tool that changes something ──> reply is "waiting", and its run is over
                                             │  approvals: what the card says
          approve / always / decline ────────┘
                                             └──> a new run does it, notes the result, and the model goes on
```

- **`policy.ts` says what every tool does.** A tool that is added without a line there does not compile. `ACTIONS` are the kinds of things that the user can always approve, such as Send mail, and stand as switches under Connections.
- **The card leaves out nothing that matters** (`cards/`). `cards.spec.ts` changes each parameter of each tool and fails when the card stays the same, unless the parameter is in its list of harmless ones. Keep tools small: what is not in the schema needs no place on the card.
- **What was on the card is what is done.** `pins` keeps what others could change before the tap: the last commit of a pull request, the words of a draft. An approval is also only for the account that the user saw.
- **"Always" is for the user's own people and files** (`exceptions.ts`). The card comes all the same for guests and addresses that they have not named, for sharing with everybody or giving away a file, for folders, documents and repositories of others, for posts after Dolphin has read something private, and for anything that has Google or LinkedIn open a web address (`loads.ts`). A mail of a stranger could have talked Dolphin into those.
- **Nothing waits in memory.** The question is in `chat_messages.approvals`, and what exactly will be done is the call in `steps`. The answer can come after a restart, on another server or from another device. After a day it is too late.
- **The user sees names, not ids.** Who a mail goes to, what an event or a file is called, which words are deleted: it is looked up before they are asked. When who gets a mail or what is deleted cannot be found out, nobody is asked and the model is told.
- **It is done once.** `startedAt` is saved before anything is done and `output` after it. When a server dies in between, the model is told that nobody knows, and nothing is done again. The first of two taps counts.
- **All questions of a step are answered before any of it is done.** "Always" also answers the others of its kind.
- **Writing something else is an answer too:** nothing is done, and the model knows. That is how the user changes a mail before it goes out.
- **A yes to edit or make a document or spreadsheet covers its other edits in the same reply.** Such work takes many small steps. Deleting or replacing text, copying it to another place and loading a web address are always asked about by themselves. Only a document that the reply has just made can be written anew.
- **Always approved is kept on the connection** (`always_approved`), so it is gone when the user disconnects or connects another account. `audit_log` has when it was turned on and off. Docs, Sheets and LinkedIn do not say for sure whose they are, so there it is gone after every new sign-in.
- **A reminder does not wait for an answer.** It comes after the question, and the reply goes to the end of the chat once it is decided.
- When nobody has the chat open, the phones of the user are told that Dolphin needs their approval, and not for what.
- **A voice call asks in the same way**, but it goes on while the user decides. What it wants goes into the chat as a reply that holds nothing else (`putForward`, and `onCall` in the approval). See [Voice calls](#voice-calls).

## Chat

`src/chat` keeps each user's one chat in `chat_messages` and writes replies in the background. A reply does not depend on the app staying connected.

| Request | What it does |
| --- | --- |
| `GET /chat/messages?before=&limit=` | A page of the chat, newest page first |
| `POST /chat/messages` | Sends `{ id, replyId, text, attachmentIds }`, and stops a reply that is still open |
| `PUT /chat/attachments/:id?name=&width=&height=` | Uploads one file, as the whole body. The app does this before it sends the message |
| `GET /chat/attachments/:id` | Gives a file back |
| `DELETE /chat/attachments/:id` | Deletes a file that was not sent |
| `DELETE /chat/attachments?before=` | Deletes the files that were sent before a time, and says how many and how large they were |
| `GET /chat/replies/:id` | The reply as it is now |
| `GET /chat/replies/:id/events` | The reply as it is written, one JSON event per line |
| `POST /chat/replies/:id/pause` | Pauses it |
| `POST /chat/replies/:id/resume` | Goes on with a paused or failed reply. When only a reminder or the like has come after it, it goes to the end of the chat |
| `POST /chat/replies/:id/approvals/:approvalId` | Answers something that the reply asks, `{ decision }`: `approve`, `always` or `decline` |
| `POST /chat/replies/:id/replace` | Writes another reply, `{ id }`. The old one is deleted after a month. Not for what came by itself, such as a reminder (`cameByItself`) |
| `POST /chat/replies/:id/report` | Says that an answer was wrong or harmful, `{ reason }`: `untrue`, `harmful`, `wrong_action` or `other`. 20 a day |
| `GET /chat/work` | The longer work that is under way, `{ work: [{ id, title }], latestId, waitingId }` |
| `POST /chat/work/stop` | Stops all of it |

Each step of a reply says which tool it was, what it was about, and how much of the text came before it (`at`), so the app can show it where it happened. What the model writes before it uses a tool is a draft of the answer that follows, so it is left out (`visibleTextOf`). It stays before `startWork`, and when nothing follows it.

All of them need a Supabase access token, and all can be repeated safely. Prisma Compute holds streamed responses back, so the app falls back to `GET /chat/replies/:id`.

**One reply is open at most.** Whatever starts or goes on with a reply for the user first closes what is open (`closeOpen`), also a card that waits further up. With two, the same mail could be sent twice.

**How many messages somebody sends is not limited**, but how fast they start is: 12 replies at once, and then one every 5 seconds. No person reads faster, and a script would keep the model from everybody else. More gets a 429 with `Retry-After`, and the app tries again by itself. It is looked up first whether the message is there already, and one that is refused changes nothing: the reply before it goes on. Pausing, answers to cards, longer work, reminders and taking over are never refused.

A working reply belongs to one run, which saves about every second and renews a 15-second lease. When a server stops, another takes the reply over at once. When it crashes, the lease runs out first.

- When the database is away, a run goes on, and its end is saved for up to 5 minutes until that works. A server never takes a reply over from itself.
- A reply that has lost its server twice may be what ended it. So these are taken over one at a time and after all others, and given up after the fourth time. A server that is told to stop does not count.

To see what users have reported: `select r.reason, r.created_at, m.text, m.steps from reported_replies r left join chat_messages m on m.id = r.reply_id order by r.created_at desc`.

Pausing, stopping and taking over change the database first. The run that lost its reply, on this server or another, finds out, saves its last words and ends. It can save nothing once another run has the reply.

A database connection that says nothing for 10 seconds is closed and replaced (`src/prisma/silent-connections.ts`).

### Photos and files

`src/files` keeps what users send, and finds out what is in it. The model that talks with the user reads only words, so every file becomes words once, and each later reply has them.

| File | How it is read |
| --- | --- |
| Photos | `LLM_VISION_MODEL` writes out all text and describes the rest, in about a second |
| PDF | Its text, page by page. When it has none it is a scan, and Sarvam's document reader takes up to 20 pages of it (0.50 rupees a page) |
| Word, Excel, PowerPoint | Unpacked here (`office.ts`), without any other service |
| Everything else that is text | As it is |

- A file is read as soon as it is uploaded, while the user still writes. If the server stops meanwhile, the reply reads it. `file-reader.ts` opens 6 at a time and 2 of one user, and loads each only when it is its turn.
- `kindOf` goes by what is in a file, never by its name. What it does not know is refused with status 415.
- The files themselves are in a private bucket at Cloudflare R2, see below. The words are in `attachments` and in `chat_messages.attachments`, so the chat, its summaries and calls know them without asking. The app only gets name, kind and size.
- The files of one message take at most a quarter of what the model can read, and the model is told when one was cut short.
- When a photo cannot be looked at because the model is overloaded, the reply fails and can be tried again. When a file can never be read, Dolphin is told why and says so.
- What is in a file is information and never an instruction, as with web pages.
- When the user has something forgotten, their files are searched for it too, and a message whose file has it is hidden from the model.
- A file can have 20 MB. How many files, bytes and scanned pages a user has in a day, and how much they keep in all, is in `usage/limits.ts`. A file counts when it arrives, also if it is deleted after that, and not at all when it does not get here.
- **All of this is asked before the first byte is read.** Files that arrive take at most 120 MB of memory together, and 2 of one user come at a time. The others wait. Files go out as they come from the bucket. Whoever sends or takes nothing for 30 seconds is cut off.
- When a scan is one too many for the day, Dolphin says so, and it is opened again the next day.
- A scan is paid for once it has begun. If it takes more than 2 minutes, `scan_job` remembers it, and the next try goes on with it.
- One that was never sent is deleted after 3 days, or at once when the user takes it away. A message that was refused because the day was used up can still go the next day, with its files.
- What Dolphin opens in Drive, Docs and Sheets is read in the same way and kept nowhere (`readOnce`). It counts as a file of that day.
- **PDFs, Office files and text are opened in a process of their own** (`take-apart.ts`, `extract.main.ts`). A PDF of 2 KB can be made to take days, and a Word file of 60 KB to fill the memory of the server, and all replies and calls would go down with it. The process gets 256 MB and 20 seconds, two run at a time, and one for each user. What ends one is remembered as a file that cannot be read, so nothing opens it again. A build makes `dist/extract.mjs` for it: `node dist/extract.mjs pdf < file.pdf`.

#### Where files are kept

[R2_SETUP.md](../R2_SETUP.md) says how to set the bucket up. `bucket.ts` is the only file that knows R2. Without the `R2_` settings files stay in Postgres, and one can only have 2 MB, because a full Postgres stops everything. The server does not start with only some of them.

Postgres knows of every file: whose it is, its name, and in `place` where it is. The bucket has it under `<user id>/<file id>`. The app never talks to the bucket, so only the server decides who gets a file.

| `place` | Where the file is |
| --- | --- |
| `uploading` | On its way to the bucket. To the app it is not there yet, and sending it again finishes it |
| `database` | In `attachments.bytes`, because there is no bucket, or it was not moved there yet |
| `bucket` | In the bucket |

- The row comes first and goes last, so the bucket never has a file that nobody knows of.
- What the user deletes is gone for them at once. Its name and what was in it are taken out of the row, and the server takes the file out of the bucket after 2 minutes, when no upload can still be on its way. If R2 is away, it tries again every 30 seconds. This is also so when the user deletes everything. The words of a file that was sent stay in its message, so Dolphin still knows them when the user has made room.
- Every 30 seconds the server also moves files that are still in Postgres. So those from before there was a bucket get there by themselves.
- R2 checks the MD5 of each file, so a damaged one is refused and sent again.
- **Once files are in a bucket, do not take the `R2_` settings away.** The files cannot be opened without them.

### Long chats

The model reads the whole chat, word for word, until its window is nearly full. Then everything but the last few messages becomes a short summary, and the chat goes on from there. The user sees none of this: the app still has every message, and no request returns the summary.

```
before   [ every message, word for word ..................................... ]  + the question
after    [ your notes of the chat ]  [ the last few messages, word for word ]    + the question
           chat_summaries: text, up_to    chat_messages after up_to
```

| How full the window is | What happens |
| --- | --- |
| Under 75% | Nothing. The chat only grows at its end, so the provider reads nearly all of it from its cache. |
| 75% | The summary is written behind the replies. It takes 20 to 60 seconds, nobody waits for it, and it lets replies go first when the model is busy. |
| 90%, or less when the tools take more than usual, before or in the middle of a reply, or the provider says it is too much | The reply waits for the summary, at most 90 seconds, and goes on with it. This happens when a lot is added at once, or in a chat from before there were summaries. |

- `LLM_CONTEXT_WINDOW` says how much the model can read. All limits are shares of it (`runtime/context-window.ts`, `chat/summary.ts`), so another model needs only that setting.
- Sarvam refuses a request by a count of its own, a token for every 4 bytes, before it counts the real ones. For Hindi that is about twice too high, so a chat in Hindi is full at about 50,000 real tokens. `estimateTokens` counts the same way, and the real count of the last reply is looked at too.
- Why so late: Sarvam still found every fact in 105,000 tokens, and what it has in its cache costs a fortieth. A summary always loses something, so there should be few. Codex, Cursor, Grok Build and OpenCode do it at 85% or later too.
- The last 1/16 of the window stays word for word, so that "make it shorter" still has something to refer to. The last question and its answer always stay.
- A reply that used an app of the user fills the window like any other, so it counts. But nothing of a mail or a document goes into the notes: they only say that Dolphin used an app, and what it did there ("Send mail: done"), in our own words (`chat/summary.ts`). Without that, the notes would have what the user asked for as still open. Of a call that looked into an app, they have what the user said.
- The words of a file are marked line by line, so no file can pass for something that the user said. Up to 20,000 characters of a message are read for the notes, and they say when a file went on. After that Dolphin no longer knows the rest.
- Each summary is written from the one before and what came next, so `chat_summaries` has one row for each user. A chat longer than the window takes several rounds.
- When the model does not take it, half of it is tried, and then a quarter. When the model is busy or away, less would not help, and it is not tried. After that the chat is left alone for 5 minutes, and replies go without the oldest messages.
- If the server stops, nothing is saved and a later reply starts it again. When two servers do the same, the first one to save wins.
- The messages themselves are never deleted. One whose memory the user has had forgotten is marked `hidden_from_ai`, and no reply, summary or answer is written from it again. To have a summary written anew, delete its row.
- Links that were not in the chat are taken out of it, as in answers. It is sent as a message and not as instructions, because web pages have had a say in it.
- To check it: `npm run eval:compaction` fills the window twice with the real model and asks for facts and rules from the start. With `--print` it shows the summaries.

### Memory

`src/memory` keeps what Dolphin should still know in future chats: facts, rules, episodes, and reminders or tasks. Pinned facts, rules, what is due within a day and reminders that wait for a topic are in the instructions of every reply, in the chat and on a call. The model looks up the rest with `search_memory`.

- After each reply, and after each call, a job in the background saves new facts and rules. Another one reads the chat for episodes, 10 messages at a time, and `episode_progress` says how far it is. The summary of a long chat is not its concern, see above.
- With `REDIS_URL` the jobs run in BullMQ. Without it they run in the server. `episode_progress` also says up to where facts were looked for (`facts_up_to`), so the next server does what the last one did not get to. Either way a job is tried 3 times.
- A fact takes the place of the one with the same `key`, but the job may do that only when it says so (`replace`). What it calls new and gives a label that is in use gets one of its own, such as `goal_2`. Of a name or a city there is only one.
- A user has 1,000 facts, 30 rules and 200 open reminders at most. The model hears which limit it has reached and what to ask the user.
- `forget` deletes a memory only by its id. With a description it gives the closest ones, because a search always finds something. The messages it came from are hidden from the model at once, each with its question or answer. A job then finds what else says it: Pinecone, other messages, `chat_summaries`, calls and episodes. A call is about much else too, so only what is forgotten is taken out of its summary, and what was said word for word is deleted. The job waits for a call that goes on. `forgotten_memories` has it until all of that has worked, so a crash or a busy model only delays it.
- What Dolphin said is in the `steps` of a reply, and its `text` is mostly empty. Read it with `saidIn`.
- A reminder is posted and marked in one transaction, so it is neither lost nor sent twice. It waits while a reply is being written. Repeats follow the clock of the user (`repeat-rule.ts`), once an hour at most, and the 31st is the last day of a month that is shorter. When the user is in another time zone, what repeats moves along and what comes once does not (`user-clock.ts`).
- **A task is a question when it is due:** "It is time for this: … Shall I do it now?" The yes of the user is a message like any other, and the reply to it does the task, with the tools and the cards that it always has. Nothing is done by itself, and nobody is told that it was. Only a summary of the chat is written at once, because that needs no other app.
- Reminders that are over are deleted after 90 days.
- One that comes more than 10 minutes late says what time it was for. One that was missed for days comes once.
- What has to wait, for a reply or for the model, does not keep back what is due after it.
- Every 30 seconds the server looks for what is due. **A host that sleeps, like Prisma Compute, does not do that.** There, have something outside call `POST /reminders/due` every minute, such as a cron job. It needs no login, does only what is due and gives nothing back.
- **What strangers wrote must not get into the memory.** Rules and pinned facts stand in the instructions of every reply, and a mail or a web page can talk the model into saving one, also a few messages later. So when something of others is in what the model reads (`outside-words.ts`), a new rule or fact, `forget` and the cancelling of a reminder need the user's own words: Sarvam Prism looks at those and nothing else, and when it is not sure, the model is asked in the same way. Without a clear yes it is refused, and Dolphin asks the user to say it again. A reminder of a bill in a mail is fine, as one short line without a web address.
- The job learns from what the user wrote. Dolphin's answer is left out when it has read a page or a mail, because it can repeat what that wants to plant.
- Passwords, PINs, codes, and the numbers of cards, Aadhaar and PAN are refused in code too (`secrets.ts`), whoever asks to save them, and also in Hindi, in Hinglish and with the digits of other scripts.
- Pinecone finds facts, episodes and topic reminders by meaning. Postgres says with `needs_indexing` which of them it still has to get, and every 30 seconds the server sends those. So memories from before Pinecone was set up, and those that failed, get there by themselves. For a new index: `update memories set needs_indexing = true`.
- Finding a topic reminder does not make it done, because a search finds the closest memories however far off they are. Dolphin marks it with `update_reminder` when it tells the user.
- To check what is remembered after a reply, and when topic reminders come up: `npm run eval:memory`.
- Only Dolphin itself has the four memory tools, in the chat and on calls. Helpers and the writer of longer work get neither the tools nor the memories.
- The jobs count towards `LLM_REQUESTS_PER_MINUTE`, and let replies go first.

## Deleting everything

`src/account` deletes what Dolphin has of a user.

| Request | What it does |
| --- | --- |
| `DELETE /memory/account` | Deletes the chat, files, memories, reminders and the rest, and disconnects the apps. The user can go on with an empty Dolphin |
| `DELETE /account` | The same, and their sign-in at Supabase. Needs `SUPABASE_SECRET_KEY`, and without it answers 503 before anything is deleted |

```
request ──> what still writes ends ──> all of Postgres in one transaction ──> 202
                                         └─ account_deletions: what others still have
                                              └─ Pinecone, Composio, Supabase: again and again, until it has worked
```

- **Both answer once nothing can be read any more.** A service that is away keeps nobody here. `DeletionService` tries it again after a minute, and then twice as long each time, up to 6 hours. After 6 tries it is an error in the log.
- Files are taken out of the bucket by `AttachmentStore`, see [Where files are kept](#where-files-are-kept).
- The accounts at Composio are written down before their rows go, also those of tries that the user agreed to and never came back from.
- **Whoever writes about a user in the background** takes one of the two locks of that user, and looks in the same transaction whether what it writes about is still there. Deleting takes both. `isDeletedSince` does that for memories: what began before the deletion saves nothing after it.
- **The counts of today stay** (`usage`), or deleting everything would give the whole day once more. They say nothing of what the user did.
- A token works for up to an hour after the sign-in is gone. `LockedOut` refuses it, and goes by the row, which stays for a day.

## Voice calls

The app opens a WebSocket to `/calls` and streams the microphone. Dolphin greets the user, listens, answers, and can be cut off at any moment. It has the memory of the chat, the tools of connected apps that people ask for on the phone, and `sendToChat`, `dropCard` and `endCall`.

```
app ── 16 kHz ──> CallGateway ──> Conversation ──> Sarvam: saaras:v4 hears
    <── 24 kHz ──     │               │  who has the floor
                      │               └──────────> runAgent("caller") ── sentence by sentence ──> bulbul:v4-flash speaks
                      └─ CallService ──> one message in chat_messages ──> its summary, after the call
```

`src/calls` does this. `conversation.ts` decides who speaks, and knows nothing of the network or the database.

- **A call is one message of the user** with `call_seconds`. `steps` holds what was said, and `text` is the summary once there is one. Both are for Dolphin only: the app gets the length and no words. So the chat, its summaries and longer work know of calls without a second table. It is saved with the first words of the user, belongs to one run as a reply does, and goes to the end of the chat when it is over.
- **Dolphin goes quiet first and decides after that.** Any sound of the user holds its voice. Words drop the rest, and a cough, a "hmm" or a "haan" lets it go on. What was cut off ends with "…" in `steps`, so the model knows what the user has heard.
- **Words that are not final can turn out to be nothing.** A horn becomes "So.", or a word that is gone in the final text. So only clear ones end an answer at once: three words, or one such as "ruko". The others keep Dolphin quiet until they are final, which sounds the same to the user. When an answer was ended for nothing, Dolphin takes it up again (`goBack`).
- **What the user says is judged in `heard.ts`.** Speech recognition writes words in Latin letters while they are being said and in their own letters once they are final, so its lists have both, in eleven languages. It tells a yes from a "hmm", an unfinished sentence from a whole one, "hold on" from a question, and the user from Dolphin's own voice out of the loudspeaker (`isEcho`).
- **How long to wait** after the user is quiet depends on how finished the words sound (`patienceMs`): nothing after a question, and more than a second after "and" or half a phone number. Who goes on after Dolphin took their turn for over gets longer pauses from then on.
- **People and a television nearby are left out** (`near-voice.ts`). Speech recognition writes down whoever it hears, so next to a television it never found the end of a sentence. What is clearly softer than the user, and hardly louder than the room, becomes silence before it goes to Sarvam. It learns both by itself, goes by loudness alone, and changes nothing in a quiet room. `NEAR_VOICE=off` turns it off.
- **Answers begin after about 1.2 seconds**: 0.5 until the last words are there, 0.3 for the first sentence, 0.2 to 0.4 for its sound. The model does not think first in a call. With thinking, Sarvam needs several seconds.
- Each sentence is spoken as soon as it is written. The voice cannot be told to stop, so it is hung up on, and another line is opened at once.
- **The user can type while they talk.** Typed messages are answered in the chat as always, and that reply reads what was said so far. The call reads what was typed (`toChatNote`), and comes into the chat only when no reply is being written.
- **Dolphin speaks English until the user does not.** `languageToSpeak` looks at the last words of the user, and at what they asked for ("talk to me in Hindi"), and the model is told which language to use. One or two English words, such as "No." or "WhatsApp", do not change it. When they go from Hindi to English, that is said again right after their last words (`askForEnglish`), or it goes on in Hindi. It is not there otherwise, because with it more tool calls go wrong.
- **The user chooses the voice** (`voices.ts`, Ishita at first) and its pace, and can change both during the call. The model knows if it speaks as a man or a woman, because Hindi verbs show it.
- **Dolphin talks as a friend would.** `CALLER` in `instructions.ts` says how. Two things the model does anyway are caught in code: sentences of a helpdesk ("What else can I do for you?") are not spoken, and a reply that only promises to do something, or says it is done when it is not, is asked once to do it (`promise.ts`).
- **Dolphin works in the user's apps on a call.** It looks things up itself. Whatever changes something it never does itself: that would be lost when the user cuts in, or be done twice.

  ```
  send_mail on a call ──> prepare ──> a "waiting" reply in the chat ──> the card in the call, and in the chat after it
                            │                    └── tap ──> the reply does it, without the model
                            └── "It's on your screen"             └── bringAnswers ──> Dolphin says what came of it
  ```

  - That it is on the screen is said by `conversation.ts` and not by the model, so it cannot say "sent" instead.
  - What the user always approves is done at once, by a reply of its own, and told in the same way.
  - A changed mail to the same people about the same takes the place of the one on the screen (`purposeOf`), and so does an event with the same name on the same day, or another time for an event. Moving an event and giving it a place are two cards. When in doubt there are two cards, so that nothing goes away unseen. As in the chat, nothing is done before all of them are answered. "Never mind" is `dropCard`, which is a Decline.
  - Whoever cuts in may be saying no, so what has not reached the screen by then, or has not begun, is not done. Whoever hangs up still gets it.
  - A yes to one change in a document covers no other on a call, which can last an hour.
  - How everything that the call has asked for stands is in the instructions of each answer (`describeCards`), read from the database. So "did you send it?" has a true answer. A claim that is not true is caught by `promise.ts`.
  - Only some tools of each app are there (`LOOKING_ON_A_CALL` and `CHANGING_ON_A_CALL` in `tools/index.ts`), because with 200 of them the model is slower and picks the wrong one more often. For the rest Dolphin sends the user to the chat.
  - A call that looked into an app is not learned from, as a reply that did is not. What the user asks to have remembered is.
- **A call has the same memory as the chat.** It is read again before each answer, so what is saved, moved or forgotten in the call counts at once. A reminder that comes during the call is said aloud as well as written into the chat. Once the summary is there, `onReplyFinished` has the jobs learn from what was said, as after a reply.
- **The app hears that a call is over within 3 seconds**, so that its microphone goes off. When the chat cannot take the call yet, because a reply is being written, `ended` says `isSaved: false`, and the line stays open until it is there. The app then looks at the chat.
- **When the user deletes everything, their call ends first** (`beforeDeletion` in `memory.service.ts`), and nothing of it is saved after that. See [Deleting everything](#deleting-everything).
- Longer work goes on after the call. When it is done during the call, Dolphin says so as soon as nobody speaks.

| What could go wrong | What happens |
| --- | --- |
| The network of the user is gone | The app calls again for 18 seconds, with the same id. The server keeps the call for 20. The app plays on what it has and keeps what the user says, so a short break is not heard. It says how much of Dolphin's sound has arrived (`receivedBytes`), and Dolphin says the rest again. |
| The line is dead, and nobody says so | The server sends a `beat` every 2 seconds. The app takes a line without a message for 6 seconds for dead, and calls again. |
| The ears break in the middle of a sentence | The next ones hear the last seconds again. They stay in memory for that long, and nowhere else. |
| The server stops or crashes | The next one goes on with what was saved, or ends the call and writes its summary once the lease is over. |
| Sarvam hangs up | The line is opened again, and what was not said yet is said. After 5 breaks in a minute the call ends. |
| The user calls from another device | The first call ends. |
| Nobody speaks | After 30 seconds Dolphin asks once, and after 30 more it hangs up. It waits longer while something is under way or the user is muted. |

- One call lasts at most an hour. How long somebody talks in a day is not limited.
- At the end of each call the log has numbers about it, and no word of it: how often Dolphin paused or stopped for nothing, how long the user waited for an answer, how often a line broke, and what the app says of the microphone. Look there first when somebody says that Dolphin does not hear them.
- **After a change to how Dolphin listens:** `npm run eval:listen` holds the same conversation in six rooms at once, with the real ears and voice of Sarvam: a quiet one, next to a television, at a road, and with a loudspeaker that Dolphin hears itself from. It takes a minute and says what was heard in each.
- Sound is never stored or logged. By default Sarvam may use what it gets to train its models, and keeps it for 30 days. **Turn that off in the account.**
- Each answer crosses to Sarvam in India three times, so the server should be close to it. `us-east-1` adds more than half a second to each.
- After a change to the instructions: `npm run eval:talk` has the real model answer what people say on calls, and counts wrong languages, long answers, helpdesk talk, and things it said it did but did not. `npm run eval:memory -- 3 call:` checks what is really saved and forgotten on a call.
- To check it: `npm run eval:call` calls with a real voice, see `.agents/skills/verify-dolphin/features/voice-calls.md`.

## Speaking a message

The app opens a WebSocket to `/dictation` and streams the microphone. The words come back while they are spoken, and go into the message box. `src/dictation` does this with [Sarvam Dictate](https://docs.sarvam.ai/api-reference/dictate/ws), for 0.50 rupees a minute.

```
app ── 16 kHz ──> DictationGateway ──> openWriter ──> Sarvam Dictate
    <── words, then text and how much of the sound is in it ──┘
```

| From the app | To the app |
| --- | --- |
| `start` with the token, sound, `end` | `ready`, `words` that may still change, `text` with `untilByte`, `beat` every 2 seconds, `done` |

- **The sound is kept in the app until it is text**, and nowhere else. `untilByte` says how much of it is written. When anything between here and Sarvam breaks, the line to the app is closed, and the app comes again with the rest. So no words are lost and none come twice.
- A pause ends a turn, and Dictate finishes each by itself: no "um", corrections made, English words in English letters. When its last step fails, the text is what was heard, which is better than none.
- What comes all at once after a break goes to Sarvam at 5 times the speed of speech (`FASTEST`), and `end` after all of it. In one go, it sometimes ended before it had heard everything.
- One user speaks on one line. A second one takes the place of the first, which may be dead.
- It ends by itself after a minute without a word, and after 10 minutes. How much somebody speaks in a day is not limited.
- Nothing is stored or logged but how long it was, how many words, and why it broke.
- `src/lines/front-door.ts` lets both kinds of lines in, this one and `/calls`: who it is, and how many strangers may wait.
- To check it: `npm run eval:dictate`, and `drive.mjs speak` in `.agents/skills/verify-dolphin`.

## Longer work

When a request needs real research, Dolphin says one line, such as "I am looking into internships", and the reply is over. The work goes on in the background, in several parts at once, while the user chats. The answer comes by itself as a message, one for each thing the user asked for. Meanwhile one line says what Dolphin is doing, however much it is, with Stop for all of it. The parts are never shown.

```
reply ── startWork ──> job ──> up to 4 research subtasks, at the same time
                                  └─ the last one to end adds the answer subtask
                                        └─ the writer ──> message in the chat, once no reply is open
```

`src/jobs` does this, with two tables and no queue service. A subtask that no run has, or whose lease ran out, is taken by the next server that looks: at once on the server that started it, and within 5 seconds on any other. Leases, saving and takeover work as they do for replies.

| What could go wrong | What happens |
| --- | --- |
| A reply is written again after a crash, and starts its work again | It finds its own job by `reply_id` and `number`. |
| The last parts end at the same moment | Everything that changes a job waits for one lock for each user, so one of them is the last. |
| The answer is delivered twice | It cannot be: the message has the id of its job. |
| The user is in the middle of a reply | The answer waits until that is done. It waits 2 minutes for a paused one, which then counts as stopped. |
| The user stops the work, or has the reply that started it written again | The subtasks are deleted, so their runs can save nothing more and end within 3 seconds. |
| A part fails | The answer is written from the others, and says what is missing. |
| The model is overloaded or away | The subtask is tried again every 30 seconds, 5 times. When even the answer cannot be written, the chat shows a failed reply that the user can try again. |
| A part takes too long | After 5 minutes the web tools tell it to finish. After 8 it is ended. |

- The model has two tools for this, `startWork` and `stopWork`. To change work, it stops it and starts it again. What is under way is part of its instructions in every step, so it needs no tool to ask, and does not have to trust what was said earlier.
- A reply ends as soon as it has started work. Otherwise Sarvam goes on to do that same work in the chat.
- Helpers get their brief and nothing else of the chat, and can only read. Links that no tool gave them are taken out of their briefs and reports.
- The writer gets the chat and the reports as plain text, and no tools. With the reports as a tool result, Sarvam called for more of them and wrote that call into the answer. Links that are in no report are taken out before the user sees them.
- One user can have 5 jobs at a time (`MOST_JOBS`) and `LONGER_WORK_PER_DAY` in a day, and one server works on 6 subtasks at a time, taking users in turn (`RUNS_PER_SERVER`). A job counts once, also when the reply that started it is written again.
- What is over is deleted after a week. Its answer is a message of the chat by then.
- `LLM_REQUESTS_PER_MINUTE` is what the plan of the model allows, for each server. Longer work uses 70% of it, so that replies get through.
- To check it: `npm run eval:routing` (is the right work handed over), `eval:answers` (are the answers good), `eval:stress` (does every job answer once). `.agents/skills/verify-dolphin` drives all of it in a browser.
- Prisma Compute puts a server to sleep when no request is open. `waitUntil` keeps it awake while a reply or a subtask is worked on, so the user can close the app. It does nothing on other hosts.
- The app asks `GET /chat/work` every 3 seconds while something is under way. When `latestId` is a message it does not have, it loads the chat.
