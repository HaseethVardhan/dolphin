import type { PrismaService } from "../prisma.service.ts";

export type Transaction = Parameters<Parameters<PrismaService["db"]["transaction"]>[0]>[0];
export type Orm = Pick<Transaction, "orm">;

/** What of a user is changed one at a time, each with its own number in the key of the lock. Taken in this order. */
const LOCKS = { chat: 0, memory: 1 };
type Part = keyof typeof LOCKS;
const PARTS = Object.keys(LOCKS) as Part[];

/** The last change that is under way or waits, by part and user. */
const last = new Map<string, Promise<unknown>>();

/**
 * Runs changes to one user's chat and jobs one at a time, across every server, or to their memories, or to both.
 *
 * Those of this server wait for each other before they take a connection. In Postgres each would hold one while it
 * waits, and then a single user could take all of them. So never call it inside of `apply`: that waits for itself.
 */
export async function changeForUser<T>(
  { db }: PrismaService,
  userId: string,
  apply: (tx: Transaction) => Promise<T>,
  parts: Part[] = ["chat"],
): Promise<T> {
  const keys = parts.map((part) => `${part} ${userId}`);
  const before = keys.map((key) => last.get(key));
  const change = (async () => {
    await Promise.allSettled(before);
    return db.transaction(async (tx) => {
      for (const part of PARTS.filter((one) => parts.includes(one))) {
        const lock = tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, ${LOCKS[part]}))`;
        await tx.execute(lock.affectedCount().build());
      }
      return apply(tx);
    });
  })();
  for (const key of keys) last.set(key, change);
  try {
    return await change;
  } finally {
    for (const key of keys) if (last.get(key) === change) last.delete(key);
  }
}
