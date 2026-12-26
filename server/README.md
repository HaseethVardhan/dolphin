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

## Agent runtime

`src/agent-core` is the one agent that chat, voice and background jobs will share. Set the `LLM_*` variables from `.env.example`, then call `runAgent()` from any service:

```ts
import { runAgent } from "../agent-core/index.ts";

for await (const event of runAgent({ history, progress, signal })) {
  if (event.type === "text") send(event.text);
}
```

The model runs until it is done, with no limit on steps, output or time. Every run ends with one `finished`, `cancelled` or `failed` event. Aborting `signal` or leaving the loop stops the model request.

A run can go on from where another one ended. Pass every event to `advance(progress, event)`, keep what it returns, and give it to the next run as `progress`. A cut-off text loses its last word first (`rewind`), because nobody can tell a whole word from half of one.

What the runtime does about trouble:

| Trouble | What happens |
| --- | --- |
| The provider is overloaded, limits us, or drops the connection | Up to 5 tries for each step, waiting longer each time or as long as the provider asks. Finished steps and text are kept. |
| The model is silent for 90 seconds | Counts as a dropped connection. |
| The provider cuts a long answer short | The model is asked to go on. |
| A tool fails or takes over 60 seconds | The model is told, and can try something else. |
| The setup is wrong or the provider refuses | The run fails at once. |

- `runtime/` runs the model and streams events.
- `providers/` turns the `LLM_*` settings into a model.
- `tools/` holds one file per tool. Register each one in `tools/index.ts`, with what the app may say a call is about: only that, the tool's name and whether it worked leave the server. A tool can run twice if its step is interrupted, so one that changes something must allow for that.

## Chat

`src/chat` keeps each user's one chat in `chat_messages` and writes replies in the background. A reply does not depend on the app staying connected.

| Request | What it does |
| --- | --- |
| `GET /chat/messages?before=&limit=` | A page of the chat, newest page first |
| `POST /chat/messages` | Sends `{ id, replyId, text }`, and stops a reply that is still open |
| `GET /chat/replies/:id` | The reply as it is now |
| `GET /chat/replies/:id/events` | The reply as it is written, one JSON event per line |
| `POST /chat/replies/:id/pause` | Pauses it |
| `POST /chat/replies/:id/resume` | Goes on with a paused or failed reply |
| `POST /chat/replies/:id/replace` | Writes another reply, `{ id }`. The old one stays in the database. |

Each step of a reply says which tool it was, what it was about, and how much of the text came before it (`at`), so the app can show it where it happened.

All of them need a Supabase access token, and all can be repeated safely. Prisma Compute holds streamed responses back, so the app falls back to `GET /chat/replies/:id`.

A working reply belongs to one run, which saves every half second and renews a 15-second lease. When a server stops, another takes the reply over at once. When it crashes, the lease runs out first.

Pausing, stopping and taking over change the database first. The run that lost its reply, on this server or another, finds out, saves its last words and ends. It can save nothing once another run has the reply.

A database connection that says nothing for 10 seconds is closed and replaced (`src/prisma/silent-connections.ts`).

The model sees the newest part of the chat that fits in about 48,000 tokens. Everything older stays saved.
