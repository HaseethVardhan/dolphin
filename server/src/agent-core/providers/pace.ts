import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

const MINUTE_MS = 60_000;
const ASK_AGAIN_MS = 250;
/** Even when the replies alone keep the model busy, longer work must get on. */
const LONGEST_WAIT_MS = 45_000;
/** What is left of the limit is for replies, because someone is looking at those. */
const SHARE_FOR_BACKGROUND = 0.7;

/** What Sarvam allows on its smallest plan. */
const limitSchema = z.coerce.number().int().positive().catch(60);

/** When this server asked the model in the last minute, oldest first. */
let asked: number[] = [];

/**
 * Counts a request to the model. One in the background first waits while the last minute was busy, so
 * that longer work never makes the user's own replies run into the limit of the provider.
 */
export async function takeTurn(isBackground: boolean, signal: AbortSignal): Promise<void> {
  const limit = limitSchema.parse(process.env.LLM_REQUESTS_PER_MINUTE) * SHARE_FOR_BACKGROUND;
  const until = Date.now() + LONGEST_WAIT_MS;
  while (inLastMinute() >= limit && isBackground && Date.now() < until) {
    await delay(ASK_AGAIN_MS, undefined, { signal });
  }
  asked.push(Date.now());
}

/** How often this server has asked the model in the last minute. */
export function inLastMinute(): number {
  asked = asked.filter((at) => at > Date.now() - MINUTE_MS);
  return asked.length;
}
