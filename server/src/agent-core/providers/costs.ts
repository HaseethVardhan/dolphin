import type { LanguageModelUsage } from "ai";

type Listener = (userId: string, amount: number) => void;

let listener: Listener = () => {};

/** Who counts what users cost. In evals, and in tests of the agent alone, nobody does. */
export function onCost(next: Listener): void {
  listener = next;
}

/** Adds what a request has cost, in millionths of a rupee. Nobody waits for it, and it never fails. */
export function charge(userId: string | undefined, amount: number): void {
  if (userId && amount > 0) listener(userId, amount);
}

/** What Exa and Composio cost is in dollars. */
export const RUPEES_FOR_A_DOLLAR = 90;

/**
 * Rupees for a million tokens, which is what one token costs in millionths of a rupee. From docs.sarvam.ai in December
 * 2026. The price of `sarvam-105b` is called introductory there, so look at it now and then.
 */
export const TOKENS = {
  chat: { new: 10, cached: 0.25, out: 25 },
  eyes: { new: 35, cached: 10, out: 90 },
};

/** The same for what is heard and spoken, and for a page of a scan. */
export const SPEECH = { heardSecond: 490_000 / 60, spokenCharacter: 2_000 };
export const SCANNED_PAGE = 500_000;

/** What an answer of the model has cost. */
export function priceOf(
  { inputTokens = 0, inputTokenDetails, outputTokens = 0 }: LanguageModelUsage,
  price: { new: number; cached: number; out: number } = TOKENS.chat,
): number {
  const cached = inputTokenDetails?.cacheReadTokens ?? 0;
  return Math.max(0, inputTokens - cached) * price.new + cached * price.cached + outputTokens * price.out;
}
