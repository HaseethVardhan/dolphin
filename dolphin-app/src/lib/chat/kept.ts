import type { Unsent } from '@/lib/chat/changes';
import type { Keeper } from '@/lib/chat/session';
import { forget, keep, namesKept, readKept } from '@/lib/kept-texts';

const DRAFT = 'dolphin-draft-';
/** Each message for itself, so that two tabs never write over what the other one keeps. */
const MESSAGE = 'dolphin-unsent-';
const LASTS_MS = 7 * 24 * 60 * 60_000;

/**
 * What the user has typed and not sent. Phones throw a page or an app away as soon as they need the room. Another tab can
 * have a draft of its own, so one that has not changed here is not written.
 */
export function draftOf(userId: string) {
  const text = read<{ text: string }>(DRAFT + userId)?.text ?? '';
  let last = text;
  return {
    text,
    keep: (next: string): void => {
      if (next === last) return;
      last = next;
      if (next.trim()) write(DRAFT + userId, { text: next });
      else forget(DRAFT + userId);
    },
  };
}

/** Messages that the server may not have, in the order they were written. */
export function keeperOf(userId: string): Keeper {
  const start = `${MESSAGE}${userId}-`;
  return {
    read: () =>
      namesKept(start)
        .flatMap((name) => read<{ unsent: Unsent }>(name)?.unsent ?? [])
        .sort((one, other) => one.message.createdAt.localeCompare(other.message.createdAt)),
    keep: (unsent) => write(start + unsent.message.id, { unsent }),
    forget: (messageId) => forget(start + messageId),
  };
}

/** Whoever has the device next must not find it. */
export function forgetAllKept(): void {
  for (const name of [...namesKept(DRAFT), ...namesKept(MESSAGE)]) forget(name);
}

function write(name: string, value: object): void {
  keep(name, JSON.stringify({ ...value, keptAt: Date.now() }));
}

function read<T>(name: string): T | null {
  try {
    const kept = JSON.parse(readKept(name) ?? 'null') as (T & { keptAt: number }) | null;
    if (kept && Date.now() - kept.keptAt < LASTS_MS) return kept;
  } catch {
    // Written only by half, or by another version.
  }
  forget(name);
  return null;
}
