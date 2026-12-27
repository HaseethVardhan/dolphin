import type { LanguageModelUsage } from "ai";

/** What one request to a service has used. */
export interface Spent {
  /** In millionths of a rupee. */
  cost?: number;
  /** Searches, and looks at a few pages. */
  web?: number;
  /** Questions to the connected apps of the user. */
  appCalls?: number;
}

/** What is left of the day of a user, for whatever goes on. It never waits for anything. */
export interface Budget {
  /** Whether the money of the day is gone. What is under way then ends with what it has. */
  isSpent(): boolean;
  left(kind: "web" | "appCalls"): number;
}

type Listener = (userId: string, spent: Spent) => void;

let listener: Listener = () => {};

/** Who counts what users cost. In evals, and in tests of the agent alone, nobody does. */
export function onSpent(next: Listener): void {
  listener = next;
}

/** Counts what a request has used, once it is known. Nobody waits for it, and it never fails. */
export function charge(userId: string | undefined, spent: Spent): void {
  if (userId) listener(userId, spent);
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
