import { z } from "zod";

/** From here on the chat is summarized behind the replies, so that it is done before the window is full. */
const NEARLY_FULL = 0.75;
/** What may be sent at most. Closer to the above, replies would have to wait for summaries that could be written behind them. */
const FULL = 0.9;
/** Kept free for the answer, which counts too. */
const FOR_THE_ANSWER = 1 / 16;
/** The chat gets at least this much, whatever else there is. */
const LEAST = 1 / 8;

/** What sarvam-105b can read and write in one request. */
const windowSchema = z.coerce.number().int().positive().catch(128_000);

export function contextWindow(): number {
  return windowSchema.parse(process.env.LLM_CONTEXT_WINDOW);
}

/**
 * How many tokens of the chat and of tool results fit in one request. `overhead` is what the instructions and the tools
 * take: 4,000 tokens without any app, and 16,000 with all of them.
 */
export function contextRoom(overhead: number): number {
  const window = contextWindow();
  return Math.floor(Math.max(Math.min(window * FULL, window * (1 - FOR_THE_ANSWER) - overhead), window * LEAST));
}

export function isNearlyFull(tokens: number): boolean {
  return tokens >= contextWindow() * NEARLY_FULL;
}
