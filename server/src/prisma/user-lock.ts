import type { PrismaService } from "../prisma.service.ts";

export type Transaction = Parameters<Parameters<PrismaService["db"]["transaction"]>[0]>[0];
export type Orm = Pick<Transaction, "orm">;

/** Runs changes to one user's chat and jobs one at a time, across every server. */
export function changeForUser<T>(
  { db }: PrismaService,
  userId: string,
  apply: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const lock = tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
    await tx.execute(lock.affectedCount().build());
    return apply(tx);
  });
}
