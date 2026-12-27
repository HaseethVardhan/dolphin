import type { PrismaService } from "../prisma.service.ts";
import type { Orm, Transaction } from "../prisma/user-lock.ts";
import { nextOccurrence, onClockOf } from "./repeat-rule.ts";

/** The chat has another one (`changeForUser`), so neither waits for the other. Take both only in that order. */
export async function lockMemories(tx: Transaction, userId: string): Promise<void> {
  const lock = tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 1))`;
  await tx.execute(lock.affectedCount().build());
}

/**
 * The user is in another time zone now. "Every day at 8" means 8 o'clock wherever they are, so what repeats moves with
 * them, or it would come in the middle of the night from then on. What comes once keeps its moment.
 */
export async function changeClock({ db }: Pick<PrismaService, "db">, userId: string, timezone: string, now = new Date()): Promise<void> {
  const timezoneNow = async ({ orm }: Orm) => (await orm.public.UserProfile.first({ id: userId }))?.timezone;
  // The app says where it is each time it is opened, and hardly ever is that somewhere else.
  if ((await timezoneNow(db)) === timezone) return;
  await db.transaction(async (tx) => {
    await lockMemories(tx, userId);
    const { UserProfile, Reminder } = tx.orm.public;
    const before = await timezoneNow(tx);
    if (!before || before === timezone) return;
    const repeating = await Reminder.where({ userId, triggerType: "time", status: "pending" })
      .where((r) => r.repeatRule.isNotNull())
      .where((r) => r.dueAt.gt(now))
      .all();
    for (const { memoryId, dueAt, repeatRule } of repeating) {
      if (!dueAt || !repeatRule || /FREQ=HOURLY/i.test(repeatRule)) continue;
      const moved = onClockOf(dueAt, before, timezone);
      const next = moved > now ? { dueAt: moved } : nextOccurrence(repeatRule, moved, now, timezone);
      // Not when it was sent or changed meanwhile.
      if (next) await Reminder.where({ memoryId, dueAt }).updateAndCount(next);
    }
    await UserProfile.where({ id: userId }).updateAndCount({ timezone });
  });
}
