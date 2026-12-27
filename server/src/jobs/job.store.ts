import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";

import { MOST_JOBS, type NewJob, type ReplyProgress } from "../agent-core/index.ts";
import { leaseEnd, type RunKey, type RunOutcome, toColumns } from "../chat/run-lease.ts";
import type { Models } from "../prisma/contract.d.ts";
import { PrismaService } from "../prisma.service.ts";
import { changeForUser, type Orm, type Transaction } from "../prisma/user-lock.ts";
import { LimitReached, Paused } from "../usage/limits.ts";
import { UsageService } from "../usage/usage.service.ts";
import { type Report, toReportMessage } from "./reports.ts";

export type JobRow = Omit<Models.public_Job, "subtasks">;
export type SubtaskRow = Omit<Models.public_Subtask, "job">;

const OPEN: JobRow["status"][] = ["working", "ready"];
/** Long after the reply that started it, or a call that tells of it. The answer is a message by then. */
const KEEP_MS = 7 * 24 * 60 * 60_000;
/** How many to choose from, so that the subtasks of one user do not hide those of the others. */
const CANDIDATES = 500;

export interface Claim {
  job: JobRow;
  subtask: SubtaskRow;
}

/**
 * Longer work, in Postgres, which is also its queue: a subtask that no run has, or whose run is gone,
 * is taken by the next server that looks. As with a reply, only the run named by `runId` can save to
 * it. What changes a job as a whole waits for the lock of its user, so the last part to finish is
 * always seen as the last, and an answer is never delivered after a stop.
 */
@Injectable()
export class JobStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(UsageService) private readonly usage: Pick<UsageService, "mayBegin" | "take">,
  ) {}

  /** The user's jobs that are under way, oldest first. */
  open(userId: string): Promise<JobRow[]> {
    return openJobs(this.prisma.db, userId);
  }

  /** The subtasks of some jobs, without what they have read so far. */
  subtasks(jobs: JobRow[]) {
    return this.prisma.db.orm.public.Subtask.where((s) => s.jobId.in(jobs.map(({ id }) => id)))
      .select("jobId", "kind", "title", "status")
      .orderBy((s) => s.position.asc())
      .all();
  }

  /**
   * Starts jobs for a reply, numbered from `first`. Finds them again when the reply is written a
   * second time. Every error tells the model what to do.
   */
  start(
    userId: string,
    reply: RunKey,
    first: number,
    jobs: NewJob[],
  ): Promise<void> {
    return changeForUser(this.prisma, userId, async (tx) => {
      const { Job, Subtask } = tx.orm.public;
      const replyId = reply.id;
      await requireOpenReply(tx, userId, reply);
      const started = await Job.where({ replyId }).select("number").all();
      const added = jobs
        .map((job, index) => ({ ...job, number: first + index }))
        .filter(({ number }) => !started.some((job) => job.number === number));
      if (added.length === 0) return;

      const open = await openJobs(tx, userId);
      if (open.length + added.length > MOST_JOBS) {
        const titles = open.map((job) => `"${job.title}"`).join(", ");
        throw new Error(
          `Only ${MOST_JOBS} things can be under way at a time, and these are already: ${titles}. Nothing was started. Tell the user, and offer to stop one of them or to do this afterwards.`,
        );
      }
      await this.takeFromDay(tx, userId, added.length);
      const created = added.map((job) => ({ ...job, id: randomUUID() }));
      await Job.createAndCount(
        created.map(({ id, number, title }) => ({ id, userId, replyId, number, title })),
      );
      await Subtask.createAndCount(
        created.flatMap(({ id, parts }) =>
          parts.map((part, position) => ({
            ...part,
            ...newSubtask(id),
            kind: "research" as const,
            position,
          })),
        ),
      );
    });
  }

  private async takeFromDay(tx: Transaction, userId: string, count: number): Promise<void> {
    try {
      await this.usage.mayBegin(userId, tx);
      await this.usage.take(tx, userId, { work: count });
    } catch (error) {
      if (error instanceof Paused) throw new Error("Dolphin rests for everybody right now, so nothing was started. Say so, and that they can ask again later.");
      if (!(error instanceof LimitReached)) throw error;
      const { most, used } = error.limit;
      const left = Math.max(0, (most ?? 0) - (used ?? 0));
      throw new Error(
        left > 0
          ? `Today there is room for ${left} more of these, and nothing was started. Start the one that matters most, or ask the user which.`
          : "The user has had as much longer work as one day allows. Nothing was started. Say so, that it goes on after midnight, and help now with a search or two of your own.",
      );
    }
  }

  /** Takes away what is long over. The titles would otherwise stay for good. */
  async deleteOld(now = Date.now()): Promise<void> {
    await this.prisma.db.orm.public.Job.where((job) => job.status.in(["delivered", "stopped"]))
      .where((job) => job.updatedAt.lt(new Date(now - KEEP_MS)))
      .deleteAndCount();
  }

  /**
   * Stops the job with this id, or with an id that starts like this, or all of them. `reply` is the one
   * that asks for it, unless the user did.
   */
  stop(userId: string, id = "", reply?: RunKey): Promise<JobRow[]> {
    return changeForUser(this.prisma, userId, async (tx) => {
      if (reply) await requireOpenReply(tx, userId, reply);
      const jobs = (await openJobs(tx, userId)).filter((job) => job.id.startsWith(id));
      await close(tx, jobs, "stopped");
      return jobs;
    });
  }

  /** Takes subtasks that are new, or whose server is gone. */
  async claim(limit: number): Promise<Claim[]> {
    const { Job, Subtask } = this.prisma.db.orm.public;
    const now = new Date();
    const free = await Subtask.where({ status: "working" })
      .where((s) => s.leaseExpiresAt.lte(now))
      .select("id", "jobId", "kind", "runId", "recoveries", "startedAt", "leaseExpiresAt")
      // "answer" comes before "research", so no amount of research can hide an answer.
      .orderBy([(s) => s.kind.asc(), (s) => s.leaseExpiresAt.asc()])
      .limit(CANDIDATES)
      .all();
    if (free.length === 0) return [];
    const busy = await Subtask.where({ status: "working" })
      .where((s) => s.leaseExpiresAt.gt(now))
      .select("jobId")
      .all();
    const jobIds = [...new Set([...free, ...busy].map(({ jobId }) => jobId))];
    const jobs = new Map(
      (await Job.where((job) => job.id.in(jobIds)).all()).map((job): [string, JobRow] => [job.id, job]),
    );

    const claimed: Claim[] = [];
    for (const { job, ...candidate } of inTurn(free, busy, jobs)) {
      if (claimed.length >= limit) break;
      const { id, runId, recoveries, startedAt, leaseExpiresAt } = candidate;
      // The time that no server had it does not count, such as while the host was asleep.
      const workedMs = startedAt && leaseExpiresAt ? leaseExpiresAt.getTime() - startedAt.getTime() : 0;
      // Another server may have taken it since.
      const subtask = await Subtask.where({ id, status: "working" })
        .where((s) => s.leaseExpiresAt.lte(now))
        .where((s) => (runId === null ? s.runId.isNull() : s.runId.eq(runId)))
        .updateFirst({
          runId: randomUUID(),
          leaseExpiresAt: leaseEnd(),
          recoveries: runId === null ? 0 : recoveries + 1,
          startedAt: new Date(now.getTime() - Math.max(0, workedMs)),
        });
      if (subtask) claimed.push({ job, subtask });
    }
    return claimed;
  }

  /** Saves a run's progress and renews its lease. False when the run should not go on. */
  save({ id, runId }: RunKey, progress: Partial<ReplyProgress>): Promise<boolean> {
    return this.write({ id, runId }, { ...toColumns(progress), leaseExpiresAt: leaseEnd() });
  }

  /** Lets any server go on with a subtask from `at`. */
  release({ id, runId }: RunKey, progress: ReplyProgress, at: Date): Promise<boolean> {
    return this.write({ id, runId }, { ...toColumns(progress), leaseExpiresAt: at });
  }

  /**
   * Ends a subtask. The last part to end adds the one that writes the answer, and that one makes the
   * job ready. Does nothing when the job was stopped, or another run has the subtask.
   */
  settle(
    job: JobRow,
    { id, runId }: RunKey,
    progress: ReplyProgress,
    outcome: RunOutcome,
  ): Promise<void> {
    return changeForUser(this.prisma, job.userId, async (tx) => {
      const { Job, Subtask } = tx.orm.public;
      const settled = await Subtask.where({ id, runId, status: "working" }).updateFirst({
        ...toColumns(progress),
        ...outcome,
        leaseExpiresAt: null,
      });
      if (!settled) return;
      if (settled.kind === "answer") {
        await Job.where({ id: job.id, status: "working" }).updateAndCount({ status: "ready" });
        return;
      }

      const parts = await Subtask.where({ jobId: job.id })
        .select("title", "status", "text")
        .orderBy((s) => s.position.asc())
        .all();
      if (parts.some(({ status }) => status === "working")) return;
      const reports = parts.map(
        ({ title, status, text }): Report => ({ title, text, isDone: status === "finished" }),
      );
      await Subtask.create({
        ...newSubtask(job.id),
        ...toColumns({ steps: [toReportMessage(job.title, reports)] }),
        kind: "answer",
        position: parts.length,
      });
    });
  }

  /** The jobs whose answers came into the chat after `since`. */
  async deliveredSince(userId: string, since: Date): Promise<JobRow[]> {
    return await this.prisma.db.orm.public.Job.where({ userId, status: "delivered" })
      .where((job) => job.updatedAt.gt(since))
      .orderBy((job) => job.updatedAt.asc())
      .all();
  }

  /** Users whose answers are written, but not in the chat yet. */
  async usersWithAnswers(): Promise<string[]> {
    const jobs = await this.prisma.db.orm.public.Job.where({ status: "ready" })
      .select("userId")
      .all();
    return [...new Set(jobs.map(({ userId }) => userId))];
  }

  private async write(
    { id, runId }: RunKey,
    values: Parameters<
      ReturnType<Orm["orm"]["public"]["Subtask"]["where"]>["updateAndCount"]
    >[0],
  ): Promise<boolean> {
    const subtask = this.prisma.db.orm.public.Subtask.where({ id, runId, status: "working" });
    return (await subtask.updateAndCount(values)) > 0;
  }
}

/**
 * The free subtasks in the order they should be taken: answers first, because everything else for them
 * is done, and then one for each user in turn, so that nobody has to wait for all the work of another.
 */
function inTurn<T extends Pick<SubtaskRow, "jobId" | "kind">>(
  free: T[],
  busy: Pick<SubtaskRow, "jobId">[],
  jobs: Map<string, JobRow>,
): (T & { job: JobRow })[] {
  const load = new Map<string, number>();
  const add = (userId: string) => {
    const before = load.get(userId) ?? 0;
    load.set(userId, before + 1);
    return before;
  };
  for (const { jobId } of busy) {
    const job = jobs.get(jobId);
    if (job) add(job.userId);
  }
  return free
    .flatMap((subtask) => {
      const job = jobs.get(subtask.jobId);
      if (!job) return [];
      return [{ ...subtask, job, turn: subtask.kind === "answer" ? -1 : add(job.userId) }];
    })
    .sort((a, b) => a.turn - b.turn);
}

/** Stops the jobs that a reply started and that are not delivered. */
export async function stopJobsOf(tx: Orm, userId: string, replyId: string): Promise<void> {
  const jobs = await openJobs(tx, userId);
  await close(tx, jobs.filter((job) => job.replyId === replyId), "stopped");
}

export interface Answer {
  job: JobRow;
  steps: SubtaskRow["steps"];
  text: string;
  failure: string | null;
}

/** Takes the answers that are written, oldest first. The caller puts them in the chat. */
export async function takeAnswers(tx: Orm, userId: string): Promise<Answer[]> {
  const { orm } = tx;
  const jobs = await orm.public.Job.where({ userId, status: "ready" })
    .orderBy((job) => job.createdAt.asc())
    .all();
  const answers: Answer[] = [];
  for (const job of jobs) {
    const subtask = await orm.public.Subtask.first({ jobId: job.id, kind: "answer" });
    if (!subtask) continue;
    const { steps, text, failure } = subtask;
    answers.push({ job, steps, text, failure });
  }
  await close(tx, answers.map(({ job }) => job), "delivered");
  return answers;
}

/** Nothing about how it was done is kept. Runs that are still busy notice when they next save. */
async function close({ orm }: Orm, jobs: JobRow[], status: "delivered" | "stopped"): Promise<void> {
  if (jobs.length === 0) return;
  const ids = jobs.map(({ id }) => id);
  await orm.public.Job.where((job) => job.id.in(ids)).updateAndCount({ status });
  await orm.public.Subtask.where((subtask) => subtask.jobId.in(ids)).deleteAndCount();
}

/** A reply that the user has stopped or replaced changes nothing any more, nor does a call that is over. */
async function requireOpenReply({ orm }: Orm, userId: string, reply: RunKey): Promise<void> {
  const { id, runId } = reply;
  const row = await orm.public.ChatMessage.where({ id, runId, userId })
    .select("status", "callSeconds")
    .first();
  // A call has its run for as long as it goes on.
  if (!row || (row.callSeconds === null && row.status !== "working")) throw new Error("This reply was stopped, so nothing was changed.");
}

async function openJobs({ orm }: Orm, userId: string): Promise<JobRow[]> {
  return await orm.public.Job.where({ userId })
    .where((job) => job.status.in(OPEN))
    .orderBy((job) => job.createdAt.asc())
    .all();
}

/** Free for the first server that looks. */
function newSubtask(jobId: string) {
  return { id: randomUUID(), jobId, leaseExpiresAt: new Date() };
}
