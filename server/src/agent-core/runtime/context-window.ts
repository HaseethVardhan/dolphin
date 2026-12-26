import { z } from "zod";

/** From here on the chat is summarized behind the replies, so that it is done before the window is full. */
const NEARLY_FULL = 0.75;
/**
 * What may be sent. The rest is for the instructions and tools, about 2,000 tokens, and for the answer. Closer
 * to the above, replies would have to wait for summaries that could be written behind them.
 */
const FULL = 0.9;

/** What sarvam-105b can read and write in one request. */
const windowSchema = z.coerce.number().int().positive().catch(128_000);

export function contextWindow(): number {
  return windowSchema.parse(process.env.LLM_CONTEXT_WINDOW);
}

/** How many tokens of the chat and of tool results fit in one request. */
export function contextRoom(): number {
  return Math.floor(contextWindow() * FULL);
}

export function isNearlyFull(tokens: number): boolean {
  return tokens >= contextWindow() * NEARLY_FULL;
}
