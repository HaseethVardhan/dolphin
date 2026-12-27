import { Inject, Injectable } from "@nestjs/common";

import { PrismaService } from "../prisma.service.ts";
import type { Transaction } from "../prisma/user-lock.ts";
import { type Kind, LIMITS } from "./limits.ts";

/** The database itself, or a transaction in it. */
export type Reader = Pick<Transaction, "raw" | "query" | "execute" | "orm">;

export interface Entry {
  userId: string;
  day: string;
  kind: Kind;
  amount: number;
}

/** Rows are kept this long, to see how use changes, and against misuse. */
const KEEP_DAYS = 35;

/** How much each user has had of what, day by day. */
@Injectable()
export class UsageStore {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** What is used now, or null when it would be more than `most`, and then nothing has changed. */
  async take(tx: Reader, { userId, day, kind, amount }: Entry, most: number): Promise<number | null> {
    // The condition below only holds for a row that is there already.
    if (amount > most) return null;
    const taken = tx.raw.sql`
      INSERT INTO public."usage" AS u (user_id, day, kind, used, updated_at)
      VALUES (${userId}::uuid, ${day}::date, ${kind}::text, ${amount}::int8, now())
      ON CONFLICT (user_id, day, kind) DO UPDATE SET used = u.used + EXCLUDED.used, updated_at = now()
      WHERE u.used + EXCLUDED.used <= ${most}::int8
      RETURNING u.used AS used`;
    const [row] = await tx.query(taken.returnsRow({ used: "pg/int8number@1" }).build());
    return row?.used ?? null;
  }

  async giveBack({ userId, day, kind, amount }: Entry): Promise<void> {
    const { db } = this.prisma;
    const given = db.raw.sql`
      UPDATE public."usage" SET used = greatest(0, used - ${amount}::int8), updated_at = now()
      WHERE user_id = ${userId}::uuid AND day = ${day}::date AND kind = ${kind}::text`;
    await db.execute(given.affectedCount().build());
  }

  /** Adds all of them at once, in the order of the keys, so that two servers never wait for each other. */
  async addAll(entries: Entry[]): Promise<void> {
    if (entries.length === 0) return;
    const { db } = this.prisma;
    const rows = JSON.stringify(entries.map(({ userId, day, kind, amount }) => ({ user_id: userId, day, kind, used: amount })));
    const added = db.raw.sql`
      INSERT INTO public."usage" AS u (user_id, day, kind, used, updated_at)
      SELECT user_id, day, kind, sum(used), now()
      FROM jsonb_to_recordset(${rows}::text::jsonb) AS added (user_id uuid, day date, kind text, used int8)
      GROUP BY user_id, day, kind ORDER BY user_id, day, kind
      ON CONFLICT (user_id, day, kind) DO UPDATE SET used = u.used + EXCLUDED.used, updated_at = now()`;
    await db.execute(added.affectedCount().build());
  }

  async usedOn(tx: Reader, userId: string, day: string): Promise<Record<Kind, number>> {
    const rows = await tx.orm.public.Usage.where({ userId, day }).select("kind", "used").all();
    const used = Object.fromEntries(Object.keys(LIMITS).map((kind) => [kind, 0])) as Record<Kind, number>;
    for (const row of rows) if (row.kind in used) used[row.kind as Kind] = row.used;
    return used;
  }

  /** What all users together have cost on a day. */
  async costOfAll(day: string): Promise<number> {
    const { db } = this.prisma;
    const sum = db.raw.sql`SELECT coalesce(sum(used), 0)::int8 AS used FROM public."usage" WHERE day = ${day}::date AND kind = 'cost'`;
    const [row] = await db.query(sum.returnsRow({ used: "pg/int8number@1" }).build());
    return row?.used ?? 0;
  }

  /** The bytes of all files that a user keeps. */
  async storageOf(tx: Reader, userId: string): Promise<number> {
    const sum = tx.raw.sql`SELECT coalesce(sum(size), 0)::int8 AS used FROM public."attachments" WHERE user_id = ${userId}::uuid AND deleted_at IS NULL`;
    const [row] = await tx.query(sum.returnsRow({ used: "pg/int8number@1" }).build());
    return row?.used ?? 0;
  }

  /** What an operator has set, by its name. */
  async settings(): Promise<Map<string, string>> {
    const rows = await this.prisma.db.orm.public.ServiceSetting.select("id", "value").all();
    return new Map(rows.map(({ id, value }) => [id, value]));
  }

  async deleteOld(): Promise<void> {
    const { db } = this.prisma;
    const old = db.raw.sql`DELETE FROM public."usage" WHERE day < current_date - ${KEEP_DAYS}::int4`;
    await db.execute(old.affectedCount().build());
  }
}
