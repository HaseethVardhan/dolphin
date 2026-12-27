import { setTimeout as delay } from "node:timers/promises";

import type { ReplyProgress } from "../agent-core/index.ts";
import { type ReplyFailure, toStorable } from "./chat-message.ts";

const SAVE_EVERY_MS = 500;
/** Renewing also tells a run that its work was paused, stopped or given to another run. */
export const RENEW_EVERY_MS = 3_000;
/** A run that says nothing for this long is gone. */
const LEASE_MS = 15_000;
const END_AGAIN_MS = 500;
const LONGEST_END_WAIT_MS = 5_000;
/** The end is worth waiting for, also when the database is away for longer than a moment. */
const TRY_END_FOR_MS = 5 * 60_000;
const MOST_REFUSALS = 5;

/** Names a run and the row it writes to. */
export interface RunKey {
  id: string;
  runId: string;
}

export type RunOutcome = { status: "finished" } | { status: "failed"; failure: ReplyFailure };
/** `waiting`: the user has to agree to something first. */
export type ReplyOutcome = RunOutcome | { status: "waiting" };

export function leaseEnd(): Date {
  return new Date(Date.now() + LEASE_MS);
}

export function toColumns({ steps, text }: Partial<ReplyProgress>) {
  return {
    ...(text !== undefined && { text: toStorable(text) }),
    ...(steps && { steps: toStored(steps) }),
  };
}

/** Something as it can be kept in a column of JSON. */
export function toStored(value: object) {
  return JSON.parse(JSON.stringify(value, (_key, part) => (typeof part === "string" ? toStorable(part) : part)));
}

/**
 * Saves what a run has written and renews its lease, until the returned function is called. `save`
 * returns false when the run should not go on, and then it is aborted. Nobody watches some runs being
 * written, and those are saved less often.
 */
export function keepSaving(
  run: { readonly progress: ReplyProgress; readonly controller: AbortController },
  save: (changed: Partial<ReplyProgress>) => Promise<boolean>,
  onProblem: (error: unknown) => void,
  saveEveryMs = SAVE_EVERY_MS,
): () => Promise<void> {
  let saved = run.progress;
  let savedAt = Date.now();
  let saving: Promise<void> | null = null;

  const saveChanges = async () => {
    const { progress } = run;
    if (Date.now() - savedAt < (progress === saved ? RENEW_EVERY_MS : saveEveryMs)) return;
    const { steps, text } = progress;
    try {
      const isOurs = await save({ text, ...(steps !== saved.steps && { steps }) });
      saved = progress;
      savedAt = Date.now();
      if (!isOurs) run.controller.abort();
    } catch (error) {
      onProblem(error);
    }
  };

  const timer = setInterval(() => {
    saving ??= saveChanges().finally(() => {
      saving = null;
    });
  }, SAVE_EVERY_MS);

  return async () => {
    clearInterval(timer);
    await saving;
  };
}

/**
 * The end of a run matters most, so it is saved again and again while the database is away. What the database refuses is
 * given up sooner.
 */
export async function saveEnd(
  save: () => Promise<unknown>,
  isStopping: () => boolean,
  onGivingUp: (error: unknown) => void,
): Promise<void> {
  const startedAt = Date.now();
  let refusals = 0;
  for (let attempt = 1; ; attempt += 1) {
    try {
      await save();
      return;
    } catch (error) {
      if (isRefusal(error)) refusals += 1;
      const isOver = refusals >= MOST_REFUSALS || Date.now() - startedAt >= TRY_END_FOR_MS;
      if (isOver || isStopping()) return onGivingUp(error);
      await delay(Math.min(END_AGAIN_MS * 2 ** attempt, LONGEST_END_WAIT_MS));
    }
  }
}

/** The database has read it and said no, because of what is in it or a rule of a table. */
function isRefusal(error: unknown): boolean {
  const { sqlState } = Object(error) as { sqlState?: unknown };
  return typeof sqlState === "string" && /^(22|23|42|54)/.test(sqlState);
}
