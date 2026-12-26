import { randomUUID } from "node:crypto";

import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { or } from "@prisma/orm-postgres/orm-client";

import type { ReplyProgress } from "../agent-core/index.ts";
import { PrismaService } from "../prisma.service.ts";
import { type MessageRow, type ReplyFailure, toStorable, withoutReasoning } from "./chat-message.ts";

type Transaction = Parameters<Parameters<PrismaService["db"]["transaction"]>[0]>[0];
type Orm = Pick<Transaction, "orm">;

/** Names a run and the reply it writes. */
export interface RunKey {
  id: string;
  runId: string;
}

export type ReplyOutcome = { status: "finished" } | { status: "failed"; failure: ReplyFailure };

/** A run that says nothing for this long is gone. */
const LEASE_MS = 15_000;
const MAX_RECOVERIES = 5;
const MAX_HISTORY_ROWS = 200;
const RECOVERY_BATCH = 10;
const NOT_RUNNING = { runId: null, leaseExpiresAt: null };

/**
 * Every message, in Postgres. A reply that is being written belongs to one run, named by `runId`:
 * only that run can save to it, so a server that lost its reply cannot overwrite the next one's work.
 * The caller names the run, and starts it only when the reply it gets back carries that name.
 */
@Injectable()
export class ChatStore {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** The newest messages before `before`, oldest first. */
  async page(userId: string, { before, limit }: { before?: number; limit: number }) {
    const rows = await visibleMessages(this.prisma.db, userId)
      .with((messages) => before !== undefined && messages.where((m) => m.position.lt(before)))
      .orderBy((m) => m.position.desc())
      .limit(limit + 1)
      .all();
    const page = rows.slice(0, limit).reverse();
    return { rows: page, nextBefore: rows.length > limit ? (page[0]?.position ?? null) : null };
  }

  async history({ userId, position }: MessageRow): Promise<MessageRow[]> {
    const summary = await this.prisma.db.orm.public.ChatSummary.first({ userId });
    const coveredUntil = summary?.coveredUntilPosition ?? null;

    const rows = await visibleMessages(this.prisma.db, userId)
      .where({ hiddenFromAi: false })
      .where((m) => m.position.lt(position))
      .with((messages) => coveredUntil !== null && messages.where((m) => m.position.gt(coveredUntil)))
      .orderBy((m) => m.position.desc())
      .limit(MAX_HISTORY_ROWS)
      .all();
    return rows.reverse();
  }

  find(userId: string, id: string): Promise<MessageRow | null> {
    return this.prisma.db.orm.public.ChatMessage.first({ id, userId });
  }

  /** Adds a message and the reply to it. Whatever reply was still open is stopped. */
  send(
    userId: string,
    { id, replyId, text }: { id: string; replyId: string; text: string },
    runId: string,
  ): Promise<MessageRow[]> {
    return this.change(userId, async (tx) => {
      const sent = await tx.orm.public.ChatMessage.first({ id, userId });
      if (sent) {
        const reply = await tx.orm.public.ChatMessage.first({ id: replyId, userId });
        return reply ? [sent, reply] : [sent];
      }

      // Only the latest reply can still be open.
      const latest = await latestMessage(tx, userId);
      if (latest?.status === "working" || latest?.status === "paused") {
        await tx.orm.public.ChatMessage.where({ id: latest.id }).updateAndCount({
          status: "stopped",
          leaseExpiresAt: null,
        });
      }
      const message = await tx.orm.public.ChatMessage.create({ id, userId, role: "user", text });
      return [message, await createReply(tx, userId, replyId, runId)];
    });
  }

  /** Pauses a reply. One that is already done stays as it is. */
  pause(userId: string, id: string): Promise<MessageRow> {
    return this.change(userId, async (tx) => {
      const paused = await tx.orm.public.ChatMessage.where({ id, userId, status: "working" })
        .updateFirst({ status: "paused", leaseExpiresAt: null });
      return paused ?? (await requireReply(tx, userId, id));
    });
  }

  /** Lets a paused or failed reply go on from where it is. */
  resume(userId: string, id: string, runId: string): Promise<MessageRow> {
    return this.change(userId, async (tx) => {
      const reply = await requireLatestReply(tx, userId, id);
      if (reply.status !== "paused" && reply.status !== "failed") return reply;
      const resumed = await tx.orm.public.ChatMessage.where({ id }).updateFirst({
        status: "working",
        failure: null,
        recoveries: 0,
        runId,
        leaseExpiresAt: leaseEnd(),
      });
      return resumed ?? reply;
    });
  }

  /** Starts another reply in place of the latest one, which is kept but no longer shown. */
  replace(userId: string, id: string, newId: string, runId: string): Promise<MessageRow> {
    return this.change(userId, async (tx) => {
      const replacement = await tx.orm.public.ChatMessage.first({ id: newId, userId });
      if (replacement) return replacement;

      await requireLatestReply(tx, userId, id);
      await tx.orm.public.ChatMessage.where({ id }).updateAndCount({
        status: "replaced",
        ...NOT_RUNNING,
      });
      return createReply(tx, userId, newId, runId);
    });
  }

  /** Saves a run's progress and renews its lease. False when the run should not go on. */
  save({ id, runId }: RunKey, progress: Partial<ReplyProgress>): Promise<boolean> {
    return this.write(
      { id, runId, status: "working" },
      { ...toColumns(progress), leaseExpiresAt: leaseEnd() },
    );
  }

  /**
   * Saves the last of a run. A reply that was finished before a pause reached it is finished, but
   * one that failed by then stays paused. False when the reply no longer takes this outcome.
   */
  finish(
    { id, runId }: RunKey,
    { steps, text }: ReplyProgress,
    outcome: ReplyOutcome,
  ): Promise<boolean> {
    const isFinished = outcome.status === "finished";
    return this.write(isFinished ? { id, runId } : { id, runId, status: "working" }, {
      ...toColumns({ steps: isFinished ? withoutReasoning(steps) : steps, text }),
      ...outcome,
      ...NOT_RUNNING,
    });
  }

  /** Saves a run that cannot go on here, for the next server to take over at once. */
  release({ id, runId }: RunKey, progress: ReplyProgress): Promise<boolean> {
    return this.write(
      { id, runId, status: "working" },
      { ...toColumns(progress), leaseExpiresAt: new Date() },
    );
  }

  /**
   * Saves the last words of a run whose reply was paused or stopped. The reply keeps its `runId`
   * for this, until another run goes on with it.
   */
  saveLastWords({ id, runId }: RunKey, progress: ReplyProgress): Promise<boolean> {
    return this.write({ id, runId }, toColumns(progress));
  }

  /** Takes over replies whose server is gone, and fails those that keep losing theirs. */
  claimAbandoned(): Promise<MessageRow[]> {
    return this.prisma.db.transaction(async (tx) => {
      const abandoned = await tx.orm.public.ChatMessage.where({ status: "working" })
        .where((m) => m.leaseExpiresAt.lte(new Date()))
        .orderBy((m) => m.leaseExpiresAt.asc())
        .limit(RECOVERY_BATCH)
        .forUpdate({ skipLocked: true })
        .all();

      const claimed: MessageRow[] = [];
      for (const { id, recoveries } of abandoned) {
        const canGoOn = recoveries < MAX_RECOVERIES;
        const row = await tx.orm.public.ChatMessage.where({ id }).updateFirst(
          canGoOn
            ? { recoveries: recoveries + 1, runId: randomUUID(), leaseExpiresAt: leaseEnd() }
            : { status: "failed", failure: "interrupted" satisfies ReplyFailure, ...NOT_RUNNING },
        );
        if (row && canGoOn) claimed.push(row);
      }
      return claimed;
    });
  }

  private async write(
    reply: RunKey & { status?: "working" },
    values: Parameters<
      ReturnType<Orm["orm"]["public"]["ChatMessage"]["where"]>["updateAndCount"]
    >[0],
  ): Promise<boolean> {
    return (await this.prisma.db.orm.public.ChatMessage.where({ ...reply }).updateAndCount(values)) > 0;
  }

  /** Runs changes to one user's chat one at a time, across every server. */
  private change<T>(userId: string, apply: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.prisma.db.transaction(async (tx) => {
      const lock = tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
      await tx.execute(lock.affectedCount().build());
      return apply(tx);
    });
  }
}

function visibleMessages({ orm }: Orm, userId: string) {
  return orm.public.ChatMessage.where({ userId }).where((m) =>
    or(m.status.isNull(), m.status.neq("replaced")),
  );
}

function latestMessage(tx: Orm, userId: string): Promise<MessageRow | null> {
  return visibleMessages(tx, userId)
    .orderBy((m) => m.position.desc())
    .first();
}

function createReply(
  { orm }: Orm,
  userId: string,
  id: string,
  runId: string,
): Promise<MessageRow> {
  return orm.public.ChatMessage.create({
    id,
    userId,
    role: "assistant",
    status: "working",
    steps: [],
    runId,
    leaseExpiresAt: leaseEnd(),
  });
}

async function requireReply({ orm }: Orm, userId: string, id: string): Promise<MessageRow> {
  const reply = await orm.public.ChatMessage.first({ id, userId, role: "assistant" });
  if (!reply) throw new NotFoundException("There is no such reply.");
  return reply;
}

async function requireLatestReply(tx: Orm, userId: string, id: string): Promise<MessageRow> {
  const reply = await requireReply(tx, userId, id);
  const latest = await latestMessage(tx, userId);
  if (latest?.id !== id) throw new ConflictException("The chat has moved on from this reply.");
  return reply;
}

function toColumns({ steps, text }: Partial<ReplyProgress>) {
  return {
    ...(text !== undefined && { text: toStorable(text) }),
    ...(steps && {
      steps: JSON.parse(
        JSON.stringify(steps, (_key, value) =>
          typeof value === "string" ? toStorable(value) : value,
        ),
      ),
    }),
  };
}

function leaseEnd(): Date {
  return new Date(Date.now() + LEASE_MS);
}
