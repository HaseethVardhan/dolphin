import { HttpException, HttpStatus } from "@nestjs/common";
import { z } from "zod";

const MB = 1024 * 1024;
const DAY_MS = 24 * 60 * 60_000;

/**
 * What one user may have in a day, unless the environment says otherwise. `unit` is what one of the setting is in the
 * table. People see the counts. `cost` stands behind them and catches what no count does, such as a very long chat: every
 * request that we pay for adds its price.
 */
export const LIMITS = {
  replies: { setting: "REPLIES_PER_DAY", usual: 100, unit: 1 },
  callSeconds: { setting: "CALL_MINUTES_PER_DAY", usual: 30, unit: 60 },
  files: { setting: "FILES_PER_DAY", usual: 30, unit: 1 },
  fileBytes: { setting: "FILE_MB_PER_DAY", usual: 100, unit: MB },
  scannedPages: { setting: "SCANNED_PAGES_PER_DAY", usual: 40, unit: 1 },
  /** A search, or a look at a few pages. */
  web: { setting: "WEB_USES_PER_DAY", usual: 100, unit: 1 },
  work: { setting: "LONGER_WORK_PER_DAY", usual: 5, unit: 1 },
  appCalls: { setting: "APP_CALLS_PER_DAY", usual: 100, unit: 1 },
  /** In millionths of a rupee: the price of a million tokens in rupees is then the price of one token. */
  cost: { setting: "RUPEES_PER_DAY", usual: 100, unit: 1_000_000 },
} as const;

export type Kind = keyof typeof LIMITS;
export type Amounts = Partial<Record<Kind, number>>;
/** Always taken in this order, so that two requests never wait for each other. */
export const KINDS = Object.keys(LIMITS) as Kind[];

/** A setting that is empty is not there. Read as a number it would be 0, and nobody could do anything. */
function settingOf(name: string, usual: number): number {
  return z.coerce.number().min(0).catch(usual).parse(process.env[name]?.trim() || undefined);
}

/** The most of it in a day, as it is counted. */
export function mostOf(kind: Kind): number {
  const { setting, usual, unit } = LIMITS[kind];
  return settingOf(setting, usual) * unit;
}

/** All files that a user keeps, in bytes. */
export function mostStorage(): number {
  return settingOf("STORAGE_MB_PER_USER", 500) * MB;
}

/** What all users together may cost in a day, in millionths of a rupee. An operator can change it while we run. */
export function mostForAll(setByOperator?: string): number {
  const rupees = z.coerce.number().min(0).safeParse(setByOperator?.trim() || undefined);
  return (rupees.success ? rupees.data : settingOf("RUPEES_PER_DAY_FOR_ALL", 2_000)) * LIMITS.cost.unit;
}

/** With `watch`, everything is counted and nothing refused. The log says what would have been. */
export function isOnlyWatching(): boolean {
  return process.env.LIMITS_MODE?.trim() === "watch";
}

/** Ours, and those of tests. They are counted and never refused. */
export function isUnlimited(userId: string): boolean {
  const ids = (process.env.UNLIMITED_USER_IDS ?? "").split(",").map((id) => id.trim());
  return userId !== "" && ids.includes(userId);
}

/** India has no summer time, so its midnight is always at 18:30 in UTC. */
const AHEAD_MS = 5.5 * 60 * 60_000;

/** The day in India, such as "2026-12-28". It is the same one for everybody, and for what all of them cost. */
export function dayOf(at = Date.now()): string {
  return new Date(at + AHEAD_MS).toISOString().slice(0, 10);
}

/** The next midnight in India, when everything starts again. */
export function resetsAt(at = Date.now()): Date {
  return new Date((Math.floor((at + AHEAD_MS) / DAY_MS) + 1) * DAY_MS - AHEAD_MS);
}

/** As people read it: minutes and not seconds, MB and not bytes. */
export function forPeople(kind: Kind | "storage", amount: number): number {
  return Math.round(amount / (kind === "storage" ? MB : LIMITS[kind].unit));
}

/** What the app gets, next to the words. */
export interface Limit {
  kind: Kind | "storage";
  /** Both are left out when it is about money, which is no business of the user. */
  most: number | null;
  used: number | null;
  /** Null when waiting does not help. */
  resetsAt: string | null;
}

/** For whoever does not know a limit by its kind, such as an app from before there was one. */
const WORDS: Record<Limit["kind"], (most: number) => string> = {
  replies: (most) => `You have sent ${most} messages today, which is the most for one day. You can go on after midnight.`,
  callSeconds: (most) => `You have talked for ${most} minutes today, which is the most for one day. You can call again after midnight.`,
  files: (most) => `You have sent ${most} files today, which is the most for one day. You can send more after midnight.`,
  fileBytes: (most) => `You can send up to ${most} MB of files in a day. Try a smaller one, or go on after midnight.`,
  scannedPages: (most) => `Dolphin has read ${most} scanned pages today, which is the most for one day. It can go on after midnight.`,
  web: () => "Dolphin has searched the web as often as one day allows. It can again after midnight.",
  work: (most) => `Dolphin has done ${most} pieces of longer work today, which is the most for one day. It can go on after midnight.`,
  appCalls: () => "Dolphin has looked into your apps as often as one day allows. It can again after midnight.",
  cost: () => "Dolphin has done a lot for you today. It can go on after midnight.",
  storage: (most) => `Your files take all of your ${most} MB. Delete old ones in Settings to send new ones.`,
};

/** The user has had all of something for today. */
export class LimitReached extends HttpException {
  readonly limit: Limit;

  constructor(kind: Limit["kind"], most: number, used: number) {
    const limit: Limit = {
      kind,
      most: kind === "cost" ? null : forPeople(kind, most),
      used: kind === "cost" ? null : forPeople(kind, used),
      resetsAt: kind === "storage" ? null : resetsAt().toISOString(),
    };
    const message = WORDS[kind](limit.most ?? 0);
    super({ statusCode: HttpStatus.TOO_MANY_REQUESTS, code: "limit_reached", message, limit }, HttpStatus.TOO_MANY_REQUESTS);
    this.limit = limit;
  }
}

/** Dolphin rests, for everybody: an operator said so, or the day has cost as much as it may. */
export class Paused extends HttpException {
  /** `reason` is what an operator wants users to read. */
  constructor(readonly reason: string | null, readonly until: Date | null) {
    const message = reason ?? "Dolphin is taking a break, and will be back soon. Nothing is lost.";
    super(
      { statusCode: HttpStatus.SERVICE_UNAVAILABLE, code: "paused", message, reason, resetsAt: until?.toISOString() ?? null },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
