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

## Agent runtime

`src/agent-core` is the one agent that chat, voice and background jobs will share. Set the `LLM_*` variables from `.env.example`, then call `runAgent()` from any service:

```ts
import { runAgent } from "../agent-core/index.ts";

for await (const event of runAgent({ messages, signal })) {
  if (event.type === "text") send(event.text);
}
```

The model runs until it is done, with no limit on steps, output or time. Every run ends with one `finished`, `cancelled` or `failed` event. Append `finished.messages` to the conversation history. Aborting `signal` or leaving the loop stops the model request.

- `runtime/` runs the model and streams events.
- `providers/` turns the `LLM_*` settings into a model.
- `tools/` holds one file per tool. Register each one in `tools/index.ts`.
