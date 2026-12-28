import { z } from "zod";

import { AgentError } from "../runtime/failure.ts";

/** A little more than the minute of the provider, because requests take unequally long to get there. */
const MINUTE_MS = 61_000;
const LOOK_EVERY_MS = 100;

/** Somebody on the phone, somebody who looks at the chat, or work that nobody looks at. */
export type Priority = "call" | "reply" | "background";

export interface Turn {
  priority: Priority;
  /** So that one user with a lot to do does not hold up the others. */
  userId?: string;
}

/**
 * - `share`: how much of the minute may be used up when one of these begins. The rest is for those that matter more.
 * - `patienceMs`: who has waited this long goes before those who have just come.
 * - `longestMs`: after this it is told that the model is busy, because an answer that comes later is worth nothing.
 */
const RULES: Record<Priority, { share: number; patienceMs: number; longestMs: number }> = {
  call: { share: 1, patienceMs: 0, longestMs: 4_000 },
  reply: { share: 0.9, patienceMs: 30_000, longestMs: 2 * 60_000 },
  background: { share: 0.7, patienceMs: 45_000, longestMs: 5 * 60_000 },
};

/** What Sarvam allows on its smallest plan. */
const limitSchema = z.coerce.number().int().positive().catch(60);

interface Waiting extends Required<Turn> {
  since: number;
  go: () => void;
  giveUp: (why: unknown) => void;
}

/** When this server asked the model in the last minute and for whom, oldest first. */
let asked: { at: number; userId: string }[] = [];
const waiting = new Set<Waiting>();
let timer: NodeJS.Timeout | undefined;
/** The provider has said that it gets too much. It counts for all of us, so everybody waits. */
let closedUntil = 0;

/**
 * Waits until the model may be asked, and counts the request. The provider allows only so many in a minute, for all
 * users together, and refuses what is over that. So calls go first, then replies, then what nobody looks at, and among
 * those the user who has asked least.
 */
export async function takeTurn({ priority, userId = "" }: Turn, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const leave = () => {
      waiting.delete(turn);
      signal.removeEventListener("abort", stop);
    };
    const turn: Waiting = {
      priority,
      userId,
      since: Date.now(),
      go: () => {
        leave();
        resolve();
      },
      giveUp: (why) => {
        leave();
        reject(why);
      },
    };
    const stop = () => turn.giveUp(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    waiting.add(turn);
    serve();
  });
}

/** Holds everybody back for a while, after the provider has said that it gets too much. */
export function noteBusy(ms: number): void {
  closedUntil = Math.max(closedUntil, Date.now() + ms);
}

function serve(): void {
  const now = Date.now();
  asked = asked.filter(({ at }) => at > now - MINUTE_MS);
  for (let next = nextOf(now); next; next = nextOf(now)) {
    asked.push({ at: now, userId: next.userId });
    next.go();
  }
  for (const turn of [...waiting]) {
    if (now - turn.since < RULES[turn.priority].longestMs) continue;
    turn.giveUp(new AgentError("busy", "Too many wait for the model", { isRetryable: false }));
  }
  if (waiting.size > 0) timer ??= setInterval(serve, LOOK_EVERY_MS);
  else {
    clearInterval(timer);
    timer = undefined;
  }
}

/** Who may go now, if anybody. */
function nextOf(now: number): Waiting | undefined {
  if (now < closedUntil || waiting.size === 0) return undefined;
  const limit = limitSchema.parse(process.env.LLM_REQUESTS_PER_MINUTE);
  const free = [...waiting].filter((turn) => asked.length < limit * shareOf(turn, now));
  const usedBy = new Map<string, number>();
  for (const { userId } of asked) usedBy.set(userId, (usedBy.get(userId) ?? 0) + 1);
  const used = (turn: Waiting) => (isOverdue(turn, now) ? 0 : (usedBy.get(turn.userId) ?? 0));
  return free.sort((a, b) => rankOf(a, now) - rankOf(b, now) || used(a) - used(b) || a.since - b.since)[0];
}

/** What has waited long may use the share of the replies, or replies alone could keep it out. */
function shareOf(turn: Waiting, now: number): number {
  const { share } = RULES[turn.priority];
  return isOverdue(turn, now) ? Math.max(share, RULES.reply.share) : share;
}

function rankOf(turn: Waiting, now: number): number {
  if (turn.priority === "call") return 0;
  if (isOverdue(turn, now)) return 1;
  return turn.priority === "reply" ? 2 : 3;
}

function isOverdue({ priority, since }: Waiting, now: number): boolean {
  return now - since >= RULES[priority].patienceMs;
}

/** How often this server has asked the model in the last minute. */
export function inLastMinute(): number {
  return asked.filter(({ at }) => at > Date.now() - MINUTE_MS).length;
}
