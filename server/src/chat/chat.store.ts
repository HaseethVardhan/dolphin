import { randomUUID } from "node:crypto";

import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { or } from "@prisma/orm-postgres/orm-client";

import type { ReplyProgress } from "../agent-core/index.ts";
import { type Approval, approvalsOf, cancelled, isPending } from "../approvals/approval.ts";
import { takeFiles } from "../files/attachment.store.ts";
import { type Answer, stopJobsOf, takeAnswers } from "../jobs/job.store.ts";
import { reportsIn } from "../jobs/reports.ts";
import { PrismaService } from "../prisma.service.ts";
import { changeForUser, type Orm, type Transaction } from "../prisma/user-lock.ts";
import {
  cameByItself,
  type ChatSummary,
  type MessageRow,
  progressOf,
  type ReplyFailure,
  type ShownRow,
  toKeep,
  toStorable,
} from "./chat-message.ts";
import { leaseEnd, type ReplyOutcome, type RunKey, toColumns, toStored } from "./run-lease.ts";

const MAX_RECOVERIES = 3;
/** Hardly any chat has this many before it is too long for the model. */
export const MAX_HISTORY_ROWS = 2_000;
const END_ROWS = 16;
const RECOVERY_BATCH = 10;
/** An answer waits this long for a reply that the user has paused, and may come back to. */
export const PAUSE_MS = 2 * 60_000;
const NOT_RUNNING = { runId: null, leaseExpiresAt: null };
/** Nobody can go back to a reply that was replaced. It is only there to find out what was wrong with it. */
const KEEP_REPLACED_MS = 30 * 24 * 60 * 60_000;
const DELETE_AT_ONCE = 200;
const MOVED_ON = "The chat has moved on from this reply.";
const ID_TAKEN = "This id is taken.";
/** What Postgres calls a value that has to be the only one of its kind, and is not. */
const UNIQUE_VIOLATION = "23505";

export interface NewMessage {
  id: string;
  replyId: string;
  text: string;
  /** Files that are here already, in the order to show them. */
  attachmentIds?: string[];
}

/**
 * Asked before a reply is started for the user, in the same transaction, and not when it is there already. It throws when
 * they have to wait, and then nothing has changed.
 */
type MayBegin = (tx: Transaction) => Promise<void>;

interface Conversation {
  summary: ChatSummary | null;
  /** Oldest first. */
  rows: MessageRow[];
}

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
      .select("id", "role", "position", "text", "steps", "approvals", "status", "failure", "callSeconds", "runId", "createdAt")
      .orderBy((m) => m.position.desc())
      .limit(limit + 1)
      .all();
    const page = rows.slice(0, limit).reverse();
    const files = await this.filesOf(page.flatMap(({ id, role }) => (role === "user" ? [id] : [])));
    const messages = page.map((row): ShownRow => ({ ...row, attachments: files.get(row.id) ?? null }));
    return { rows: messages, nextBefore: rows.length > limit ? (page[0]?.position ?? null) : null };
  }

  /** The files of some messages, without all the words that are in them. Those can be many MB for one page. */
  private async filesOf(ids: string[]): Promise<Map<string, ShownRow["attachments"]>> {
    if (ids.length === 0) return new Map();
    const { db } = this.prisma;
    const files = db.raw.sql`
      SELECT id, (
        SELECT jsonb_agg(file - 'contents' ORDER BY place)
        FROM jsonb_array_elements(attachments) WITH ORDINALITY AS files (file, place)
      ) AS files
      FROM public."chat_messages"
      WHERE attachments IS NOT NULL
        AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(ids)}::text::jsonb))`;
    const rows = await db.query(files.returnsRow({ id: "pg/uuid@1", files: "pg/jsonb@1" }).build());
    return new Map(rows.map(({ id, files }) => [id, files as ShownRow["attachments"]]));
  }

  /** What a reply answers: the summary of the old chat, and the newest messages that are not in it. */
  async history({ userId, position }: MessageRow): Promise<Conversation> {
    // In this order: a summary that is saved in between would otherwise leave a gap.
    const summary = await this.summary(userId);
    // What the reply is to is always there, also when it is written again after the user had it forgotten.
    const question = await this.prisma.db.orm.public.ChatMessage.where({ userId, role: "user" })
      .where((m) => m.position.lt(position))
      .select("id")
      .orderBy((m) => m.position.desc())
      .first();
    const rows = await visibleMessages(this.prisma.db, userId)
      .where((m) => (question ? or(m.hiddenFromAi.eq(false), m.id.eq(question.id)) : m.hiddenFromAi.eq(false)))
      .where((m) => m.position.gt(summary?.upTo ?? 0))
      .where((m) => m.position.lt(position))
      .orderBy((m) => m.position.desc())
      .limit(MAX_HISTORY_ROWS)
      .all();
    return { summary, rows: rows.reverse() };
  }

  /**
   * The same for the next summary, which goes on with the oldest messages that are in none. Those with content of an app
   * are there too: they fill the window like the others, and the summary says that there was something (`summary.ts`).
   */
  async unsummarized(userId: string): Promise<Conversation> {
    const summary = await this.summary(userId);
    const rows = await visibleMessages(this.prisma.db, userId)
      .where({ hiddenFromAi: false })
      .where((m) => m.position.gt(summary?.upTo ?? 0))
      .orderBy((m) => m.position.asc())
      .limit(MAX_HISTORY_ROWS)
      .all();
    return { summary, rows };
  }

  /** Marks a message that has content of another app of the user. Nothing of that goes into memories and summaries. */
  async tagSourceConnection(id: string, userId: string, sourceConnectionId: string): Promise<void> {
    await this.prisma.db.orm.public.ChatMessage.where({ id, userId }).updateAndCount({
      sourceConnectionId,
    });
  }

  /**
   * False when `before`, the summary that this one was made from, is no longer the latest: another server
   * has replaced it, or something was taken out of it that the user wants forgotten. The same when that
   * happened to one of the messages it was made from: they are hidden, and the summary of a call is changed.
   * They can also be gone, when the user has deleted everything.
   */
  saveSummary(
    userId: string,
    before: ChatSummary | null,
    next: ChatSummary,
    messages: Pick<MessageRow, "id" | "text">[],
  ): Promise<boolean> {
    return this.change(userId, async (tx) => {
      const textOf = new Map(messages.map(({ id, text }) => [id, text]));
      const current = await tx.orm.public.ChatMessage.where({ userId })
        .where((m) => m.id.in([...textOf.keys()]))
        .select("id", "text", "hiddenFromAi")
        .all();
      if (current.length < textOf.size) return false;
      if (current.some(({ id, text, hiddenFromAi }) => hiddenFromAi || text !== textOf.get(id))) return false;
      const values = { text: toStorable(next.text), upTo: next.upTo };
      const latest = await tx.orm.public.ChatSummary.first({ userId });
      if (latest?.upTo !== before?.upTo || latest?.text !== before?.text) return false;
      if (latest) await tx.orm.public.ChatSummary.where({ userId }).updateAndCount(values);
      else await tx.orm.public.ChatSummary.create({ userId, ...values });
      return true;
    });
  }

  private summary(userId: string): Promise<ChatSummary | null> {
    return this.prisma.db.orm.public.ChatSummary.first({ userId });
  }

  /** The last few messages up to this one, with it, for the model. */
  async endOfChat({ userId, position }: MessageRow): Promise<MessageRow[]> {
    const rows = await visibleMessages(this.prisma.db, userId)
      .where({ hiddenFromAi: false })
      .where((m) => m.position.lte(position))
      .orderBy((m) => m.position.desc())
      .limit(END_ROWS)
      .all();
    return rows.reverse();
  }

  latest(userId: string): Promise<LatestMessage | null> {
    return latestMessage(this.prisma.db, userId);
  }

  /** The reply that has asked the user something. There is one at most. */
  async waitingId(userId: string): Promise<string | null> {
    const waiting = await this.prisma.db.orm.public.ChatMessage.where({ userId, status: "waiting" })
      .select("id", "approvals")
      .first();
    return waiting && approvalsOf(waiting).some(isPending) ? waiting.id : null;
  }

  find(userId: string, id: string): Promise<MessageRow | null> {
    return this.prisma.db.orm.public.ChatMessage.first({ id, userId });
  }

  /** Adds a message and the reply to it. Whatever reply was still open is stopped. */
  send(
    userId: string,
    { id, replyId, text, attachmentIds = [] }: NewMessage,
    runId: string,
    mayBegin: MayBegin = async () => {},
  ): Promise<MessageRow[]> {
    return this.change(userId, async (tx) => {
      const sent = await tx.orm.public.ChatMessage.first({ id, userId });
      if (sent) {
        const reply = await tx.orm.public.ChatMessage.first({ id: replyId, userId });
        if (sent.role !== "user" || reply?.role !== "assistant") throw new ConflictException(ID_TAKEN);
        return [sent, reply];
      }

      await mayBegin(tx);
      await closeOpen(tx, userId);
      const attachments = await takeFiles(tx, userId, id, attachmentIds);
      const message = await tx.orm.public.ChatMessage.create({
        id,
        userId,
        role: "user",
        text,
        ...(attachments && { attachments }),
      });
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

  /**
   * Lets a paused or failed reply go on from where it is. When only something that came by itself stands after it, such as
   * a reminder, it goes to the end of the chat first.
   */
  resume(userId: string, id: string, runId: string, mayBegin: MayBegin = async () => {}): Promise<MessageRow> {
    return this.change(userId, async (tx) => {
      const reply = await requireReply(tx, userId, id);
      const latest = await latestMessage(tx, userId);
      const canGoOn = reply.status === "paused" || reply.status === "failed";
      if (latest?.id !== id && !(canGoOn && (await isUnanswered(tx, reply)))) throw new ConflictException(MOVED_ON);
      if (!canGoOn) return reply;
      await mayBegin(tx);
      await closeOpen(tx, userId, id);
      if (latest?.id !== id) await moveToEnd(tx, id);
      // Its last run may be saving its end just now, on another server.
      const resumed = await tx.orm.public.ChatMessage.where({ id, status: reply.status }).updateFirst({
        status: "working",
        failure: null,
        recoveries: 0,
        runId,
        leaseExpiresAt: leaseEnd(),
      });
      return resumed ?? (await requireReply(tx, userId, id));
    });
  }

  /** Starts another reply in place of the latest one, which is no longer shown, and deleted after a while. */
  replace(
    userId: string,
    id: string,
    newId: string,
    runId: string,
    mayBegin: MayBegin = async () => {},
  ): Promise<MessageRow> {
    return this.change(userId, async (tx) => {
      const replacement = await tx.orm.public.ChatMessage.first({ id: newId, userId });
      if (replacement && replacement.role !== "assistant") throw new ConflictException(ID_TAKEN);
      if (replacement) return replacement;

      const replaced = await requireReply(tx, userId, id);
      if ((await latestMessage(tx, userId))?.id !== id) throw new ConflictException(MOVED_ON);
      if (cameByItself(replaced)) throw new ConflictException("Nobody asked for this message, so there is no other answer to it.");
      await mayBegin(tx);
      await closeOpen(tx, userId);
      await tx.orm.public.ChatMessage.where({ id }).updateAndCount({
        status: "replaced",
        ...NOT_RUNNING,
      });
      // The new reply decides again whether to start any.
      await stopJobsOf(tx, userId, id);
      // Another answer to longer work is written from the same reports.
      const steps = reportsIn(progressOf(replaced).steps);
      // It says again what the user has had forgotten since, so it is hidden from the model like the first one.
      return createReply(tx, userId, newId, runId, { steps, hiddenFromAi: replaced.hiddenFromAi });
    });
  }

  /**
   * Puts the answers of finished jobs at the end of the chat, unless a reply is open there: only the
   * latest message can be an open reply. One that waits for the user is not open. It goes to the end once
   * they decide. The message has the id of its job, so it cannot come twice.
   */
  deliver(userId: string): Promise<Answer[]> {
    return this.change(userId, async (tx) => {
      const latest = await latestMessage(tx, userId);
      const isPaused = latest?.status === "paused";
      if (latest?.status === "working") return [];
      if (isPaused && Date.now() - latest.updatedAt.getTime() < PAUSE_MS) return [];

      const answers = await takeAnswers(tx, userId);
      if (isPaused && answers.length > 0) await stopReply(tx, latest);
      for (const { job, steps, text, failure } of answers) {
        await tx.orm.public.ChatMessage.create({
          id: job.id,
          userId,
          role: "assistant",
          status: failure === null ? "finished" : "failed",
          failure,
          steps,
          text,
        });
      }
      return answers;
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
    approvals: Approval[] = [],
  ): Promise<boolean> {
    const isFinished = outcome.status === "finished";
    return this.write(isFinished ? { id, runId } : { id, runId, status: "working" }, {
      ...toColumns({ steps: isFinished ? toKeep(steps) : steps, text }),
      ...outcome,
      ...(approvals.length > 0 && { approvals: toStored(approvals) }),
      ...NOT_RUNNING,
    });
  }

  /** Saves a run that cannot go on here, for the next server to take over at once. Without a run, nobody has lost it. */
  release({ id, runId }: RunKey, progress: ReplyProgress): Promise<boolean> {
    return this.write(
      { id, runId, status: "working" },
      { ...toColumns(progress), runId: null, leaseExpiresAt: new Date() },
    );
  }

  /**
   * Saves the last words of a run whose reply was paused or stopped. The reply keeps its `runId`
   * for this, until another run goes on with it. One that was stopped never does.
   */
  async saveLastWords({ id, runId }: RunKey, { steps, text }: ReplyProgress): Promise<boolean> {
    const isStopped = await this.write({ id, runId, status: "stopped" }, toColumns({ steps: toKeep(steps), text }));
    return isStopped || this.write({ id, runId }, toColumns({ steps, text }));
  }

  /**
   * Takes over replies whose server is gone, and fails those that keep losing theirs. Gives both. `ours` are those that this
   * server is still writing, also when the database was away for so long that their leases are over.
   *
   * A reply that has lost its server twice may be what ended it. These come last and one at a time (`mayTakeSuspect`), so
   * that the others are saved from it.
   */
  claimAbandoned(ours: string[] = [], mayTakeSuspect = true): Promise<MessageRow[]> {
    return this.prisma.db.transaction(async (tx) => {
      const abandoned = await tx.orm.public.ChatMessage.where({ status: "working" })
        .where((m) => m.leaseExpiresAt.lte(new Date()))
        .with((messages) => ours.length > 0 && messages.where((m) => m.id.notIn(ours)))
        .orderBy([(m) => m.recoveries.asc(), (m) => m.leaseExpiresAt.asc()])
        .limit(RECOVERY_BATCH)
        .forUpdate({ skipLocked: true })
        .all();

      const changed: MessageRow[] = [];
      let canTakeSuspect = mayTakeSuspect;
      for (const { id, runId, recoveries } of abandoned) {
        // A server that is told to stop gives its replies away, and that says nothing about them.
        const losses = runId === null ? recoveries : recoveries + 1;
        const isLost = losses > MAX_RECOVERIES;
        const isSuspect = runId !== null && losses > 1;
        if (isSuspect && !isLost) {
          if (!canTakeSuspect) continue;
          canTakeSuspect = false;
        }
        const row = await tx.orm.public.ChatMessage.where({ id }).updateFirst(
          isLost
            ? { status: "failed", failure: "interrupted" satisfies ReplyFailure, ...NOT_RUNNING }
            : { recoveries: losses, runId: randomUUID(), leaseExpiresAt: leaseEnd() },
        );
        if (row) changed.push(row);
      }
      return changed;
    });
  }

  /** Stops whatever is open, for good. */
  stopOpen(userId: string): Promise<void> {
    return this.change(userId, (tx) => closeOpen(tx, userId));
  }

  /** Deletes replies that were replaced long ago, a few at a time. Gives how many. */
  async deleteReplaced(before = new Date(Date.now() - KEEP_REPLACED_MS)): Promise<number> {
    const { ChatMessage } = this.prisma.db.orm.public;
    let deleted = 0;
    while (true) {
      const old = await ChatMessage.where({ status: "replaced" })
        .where((m) => m.createdAt.lt(before))
        .select("id")
        .limit(DELETE_AT_ONCE)
        .all();
      if (old.length === 0) return deleted;
      deleted += await ChatMessage.where({ status: "replaced" })
        .where((m) => m.id.in(old.map(({ id }) => id)))
        .deleteAndCount();
    }
  }

  private async write(
    reply: RunKey & { status?: "working" | "stopped" },
    values: Parameters<
      ReturnType<Orm["orm"]["public"]["ChatMessage"]["where"]>["updateAndCount"]
    >[0],
  ): Promise<boolean> {
    return (await this.prisma.db.orm.public.ChatMessage.where({ ...reply }).updateAndCount(values)) > 0;
  }

  /** The app picks the ids of new messages. One that somebody else has already is refused like any other wrong request. */
  private async change<T>(userId: string, apply: (tx: Transaction) => Promise<T>): Promise<T> {
    try {
      return await changeForUser(this.prisma, userId, apply);
    } catch (error) {
      throw isTaken(error) ? new ConflictException(ID_TAKEN) : error;
    }
  }
}

function isTaken(error: unknown): boolean {
  const { sqlState, table } = Object(error) as { sqlState?: unknown; table?: unknown };
  return sqlState === UNIQUE_VIOLATION && table === "chat_messages";
}

function visibleMessages({ orm }: Orm, userId: string) {
  return orm.public.ChatMessage.where({ userId }).where((m) =>
    or(m.status.isNull(), m.status.neq("replaced")),
  );
}

export type LatestMessage = Pick<MessageRow, "id" | "status" | "updatedAt">;

/** Without its steps, because it is asked for every few seconds and they can be long. */
export function latestMessage(tx: Orm, userId: string): Promise<LatestMessage | null> {
  return visibleMessages(tx, userId)
    .select("id", "status", "updatedAt")
    .orderBy((m) => m.position.desc())
    .first();
}

/** One that has finished in the meantime stays finished. */
export function stopReply({ orm }: Orm, { id, status }: LatestMessage): Promise<number> {
  return orm.public.ChatMessage.where({ id, status }).updateAndCount({
    status: "stopped",
    leaseExpiresAt: null,
  });
}

/** The user went on with something else, or did not answer in time, so nothing of it is done any more. */
export async function closeWaiting({ orm }: Orm, reply: MessageRow): Promise<MessageRow> {
  const values = { approvals: toStored(cancelled(approvalsOf(reply))), ...toColumns({ steps: toKeep(progressOf(reply).steps) }) };
  return (await orm.public.ChatMessage.where({ id: reply.id }).updateFirst({ status: "stopped", ...values })) ?? reply;
}

/**
 * Stops the reply that is open, but not `keep`. There is one at most, so whatever starts or goes on with a reply for the
 * user asks for this first. With two, both would be written at the same time, and could do the same thing twice.
 */
export async function closeOpen(tx: Orm, userId: string, keep?: string): Promise<void> {
  const latest = await latestMessage(tx, userId);
  const isOpen = latest?.status === "working" || latest?.status === "paused";
  if (isOpen && latest.id !== keep) await stopReply(tx, latest);
  await closeQuestions(tx, userId, keep);
}

/** Closes what waits for the user, but not `keep`. It can stand further up: a reminder does not wait for them. */
export async function closeQuestions(tx: Orm, userId: string, keep?: string): Promise<void> {
  const waiting = await tx.orm.public.ChatMessage.where({ userId, status: "waiting" }).all();
  for (const reply of waiting) if (reply.id !== keep) await closeWaiting(tx, reply);
}

/** Only the latest message can be an open reply, so one that goes on later has to become that. */
export async function moveToEnd(tx: Transaction, id: string): Promise<void> {
  const moved = tx.raw.sql`
    UPDATE public."chat_messages"
    SET position = nextval(pg_get_serial_sequence('public.chat_messages', 'position'))
    WHERE id = ${id}::uuid`;
  await tx.execute(moved.affectedCount().build());
}

/** Whether nothing of the user, and nothing that is being written, has come after a reply. */
async function isUnanswered(tx: Orm, { userId, position }: MessageRow): Promise<boolean> {
  const next = await visibleMessages(tx, userId)
    .where((m) => m.position.gt(position))
    .where((m) => or(m.role.eq("user"), m.status.eq("working")))
    .select("id")
    .first();
  return next === null;
}

function createReply(
  { orm }: Orm,
  userId: string,
  id: string,
  runId: string,
  { steps = [], hiddenFromAi = false }: { steps?: ReplyProgress["steps"]; hiddenFromAi?: boolean } = {},
): Promise<MessageRow> {
  return orm.public.ChatMessage.create({
    id,
    userId,
    role: "assistant",
    status: "working",
    hiddenFromAi,
    ...toColumns({ steps }),
    runId,
    leaseExpiresAt: leaseEnd(),
  });
}

async function requireReply({ orm }: Orm, userId: string, id: string): Promise<MessageRow> {
  const reply = await orm.public.ChatMessage.first({ id, userId, role: "assistant" });
  if (!reply) throw new NotFoundException("There is no such reply.");
  return reply;
}
