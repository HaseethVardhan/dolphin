import { setTimeout as delay } from "node:timers/promises";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { waitUntil } from "@prisma/compute";

import {
  advance,
  type AgentInput,
  type ReplyProgress,
  runAgent,
  type WorkDesk,
} from "../agent-core/index.ts";
import { progressOf, type ReplyFailure, toHistory } from "../chat/chat-message.ts";
import { ChatStore } from "../chat/chat.store.ts";
import {
  keepSaving,
  RENEW_EVERY_MS,
  type RunKey,
  type RunOutcome,
  saveEnd,
} from "../chat/run-lease.ts";
import { NotificationService } from "../notifications/notification.service.ts";
import { UsageService } from "../usage/usage.service.ts";
import { describeWork } from "./describe-work.ts";
import { type JobRow, JobStore, type SubtaskRow } from "./job.store.ts";
import { briefing, reportOf, toWriterInput, WRAP_UP_AFTER_MS } from "./reports.ts";

const LOOK_EVERY_MS = 5_000;
const TIDY_EVERY_MS = 6 * 60 * 60_000;
/** The model provider limits how much we may ask, and the user's own replies need some of that. */
const RUNS_PER_SERVER = 6;
/** One that does not finish when it is told to is ended. */
const LONGEST_MS = 8 * 60_000;
const MAX_RECOVERIES = 5;
const AGAIN_AFTER_MS = 30_000;
/** These may go away by themselves. */
const PASSING: ReplyFailure[] = ["busy", "unavailable", "empty"];

interface SubtaskRun extends RunKey {
  progress: ReplyProgress;
  readonly controller: AbortController;
  done: Promise<void>;
}

/** Works on the jobs that Dolphin starts in its replies, and brings their answers to the chat. */
@Injectable()
export class JobService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(JobService.name);
  private readonly runs = new Map<string, SubtaskRun>();
  private timer: NodeJS.Timeout | undefined;
  private tidyTimer: NodeJS.Timeout | undefined;
  private looking: Promise<void> | null = null;
  private shouldLookAgain = false;
  private isStopping = false;

  constructor(
    @Inject(JobStore) private readonly store: JobStore,
    @Inject(ChatStore) private readonly chat: ChatStore,
    @Inject(NotificationService) private readonly notifications: NotificationService,
    @Inject(UsageService) private readonly usage: UsageService,
  ) {}

  onApplicationBootstrap(): void {
    void this.look();
    this.timer = setInterval(() => void this.look(), LOOK_EVERY_MS);
    this.timer.unref();
    this.tidyTimer = setInterval(() => void this.tidy(), TIDY_EVERY_MS);
    this.tidyTimer.unref();
  }

  private async tidy(): Promise<void> {
    await this.store.deleteOld().catch((error) => this.logger.warn(`Could not take away old jobs: ${String(error)}`));
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.isStopping = true;
    clearInterval(this.timer);
    clearInterval(this.tidyTimer);
    await this.looking;
    for (const { controller } of this.runs.values()) controller.abort();
    await Promise.all([...this.runs.values()].map(({ done }) => done));
  }

  async list(userId: string): Promise<{ id: string; title: string }[]> {
    return (await this.store.open(userId)).map(({ id, title }) => ({ id, title }));
  }

  deliveredSince(userId: string, since: Date): Promise<JobRow[]> {
    return this.store.deliveredSince(userId, since);
  }

  async stop(userId: string): Promise<void> {
    await this.store.stop(userId);
  }

  /**
   * Lets one step of a reply start and stop jobs. A step that is tried again after its connection was
   * lost has a desk of its own, which counts from `first` again and so finds the jobs that were started.
   * A call goes on starting them, so there `first` is how many it has started by then.
   */
  deskFor({ userId, id, runId }: RunKey & { userId: string }, first = 0): WorkDesk {
    const run = { id, runId };
    let started = first;
    return {
      describe: () => this.describe(userId),
      start: async (jobs) => {
        const first = started;
        started += jobs.length;
        await this.store.start(userId, run, first, jobs);
        void this.look();
      },
      stop: async (id) => (await this.store.stop(userId, id, run)).map(({ title }) => title),
    };
  }

  /** Looks for something to do: subtasks that no run has, and answers that can go to the chat. */
  look(): Promise<void> {
    this.shouldLookAgain = true;
    this.looking ??= this.lookOnce().finally(() => {
      this.looking = null;
      if (this.shouldLookAgain && !this.isStopping) return this.look();
    });
    return this.looking;
  }

  private async lookOnce(): Promise<void> {
    this.shouldLookAgain = false;
    if (this.isStopping) return;
    try {
      const free = RUNS_PER_SERVER - this.runs.size;
      if (free > 0) for (const claimed of await this.store.claim(free)) this.start(claimed);
      for (const userId of await this.store.usersWithAnswers()) await this.deliver(userId);
    } catch (error) {
      this.logger.warn(`Could not look for work: ${String(error)}`);
    }
  }

  /** Trouble with the chat of one user must not hold up the others. */
  private async deliver(userId: string): Promise<void> {
    try {
      for (const { job: { id, title, createdAt }, failure } of await this.chat.deliver(userId)) {
        this.logger.log(`Job ${id} is answered, ${secondsSince(createdAt)} s after it was started`);
        this.notifications.tell(userId, {
          kind: "answers",
          title: failure === null ? "Your answer is ready" : "Dolphin could not finish",
          body: title,
          url: "/chat",
          tag: id,
        });
      }
    } catch (error) {
      this.logger.error(`Could not deliver an answer yet: ${String(error)}`);
    }
  }

  private start({ job, subtask }: { job: JobRow; subtask: SubtaskRow }): void {
    const { id, runId } = subtask;
    if (!runId) return;
    const run: SubtaskRun = {
      id,
      runId,
      progress: progressOf(subtask),
      controller: new AbortController(),
      done: Promise.resolve(),
    };
    // Our own run can lose its lease while the database is away.
    this.runs.get(id)?.controller.abort();
    this.runs.set(id, run);
    run.done = this.work(run, job, subtask).finally(() => {
      if (this.runs.get(id) === run) this.runs.delete(id);
      return this.look();
    });
    // Without it the host sleeps soon after the user closes the app.
    waitUntil(run.done, { signal: AbortSignal.timeout(2 * LONGEST_MS) });
  }

  private async work(run: SubtaskRun, job: JobRow, subtask: SubtaskRow): Promise<void> {
    const name = `${subtask.kind} ${subtask.position} of job ${job.id}`;
    const startedAt = Date.now();
    const firstStartedAt = subtask.startedAt?.getTime() ?? startedAt;
    const timeout = AbortSignal.timeout(Math.max(0, firstStartedAt + LONGEST_MS - startedAt));
    this.logger.log(
      subtask.recoveries > 0
        ? `${name} goes on, try ${subtask.recoveries + 1}`
        : `${name} starts after ${secondsSince(subtask.createdAt)} s`,
    );
    const tokens = { input: 0, output: 0 };
    let outcome: RunOutcome | null = null;
    const stopSaving = keepSaving(
      run,
      (changed) => this.store.save(run, changed),
      (error) => this.logger.warn(`Could not save ${name} yet: ${String(error)}`),
      RENEW_EVERY_MS,
    );

    try {
      if (subtask.recoveries > MAX_RECOVERIES) {
        outcome = failed("interrupted");
      } else {
        const input = await this.inputFor(job, subtask, new Date(firstStartedAt + WRAP_UP_AFTER_MS));
        const events = runAgent({
          progress: run.progress,
          ...input,
          userId: job.userId,
          isBackground: true,
          budget: await this.usage.budgetFor(job.userId),
          signal: AbortSignal.any([run.controller.signal, timeout]),
        });
        for await (const event of events) {
          run.progress = advance(run.progress, event);
          if (event.type === "step") {
            tokens.input += event.usage.inputTokens ?? 0;
            tokens.output += event.usage.outputTokens ?? 0;
          } else if (event.type === "retrying") {
            this.logger.warn(`${name}: ${event.failure.message}. Try ${event.attempt} is next.`);
          } else if (event.type === "failed") {
            this.logger.error(`${name} failed: ${event.failure.message}`);
            outcome = failed(event.failure.reason);
          } else if (event.type === "finished") {
            outcome = { status: "finished" };
          }
        }
      }
    } catch (error) {
      this.logger.error(`${name} broke off`, error instanceof Error ? error.stack : String(error));
      outcome = failed("internal");
    }

    await stopSaving();
    if (!outcome && timeout.aborted) outcome = failed("unavailable");
    await this.saveLast(run, job, subtask, outcome, timeout.aborted);
    this.logger.log(
      `${name} ${outcome?.status ?? "broke off"} after ${Date.now() - startedAt} ms, ${tokens.input} tokens in, ${tokens.output} out`,
    );
  }

  private async inputFor(
    job: JobRow,
    { kind, brief, steps, text }: SubtaskRow,
    wrapUpAt: Date,
  ): Promise<Pick<AgentInput, "history" | "role" | "progress" | "wrapUpAt">> {
    if (kind === "research") return { role: "helper", history: briefing(brief), wrapUpAt };
    // The chat as it was when the user asked for this. What came later has had its own replies.
    const reply = await this.chat.find(job.userId, job.replyId);
    const history = reply ? toHistory(await this.chat.endOfChat(reply)) : [];
    return toWriterInput(history, progressOf({ steps, text })) ?? { history };
  }

  private async saveLast(
    run: SubtaskRun,
    job: JobRow,
    { kind, brief, recoveries }: SubtaskRow,
    outcome: RunOutcome | null,
    isLate: boolean,
  ): Promise<void> {
    const { progress } = run;
    const isPassing = outcome?.status === "failed" && PASSING.includes(outcome.failure);
    const goesOn = isPassing && !isLate && recoveries < MAX_RECOVERIES;
    // Not all at the same moment, or they would run into the same limit again.
    const waitMs = goesOn ? AGAIN_AFTER_MS * (1 + Math.random()) : 0;
    if (goesOn) waitUntil(delay(waitMs + LOOK_EVERY_MS));

    await saveEnd(
      async () => {
        if (outcome && !goesOn) {
          const end = kind === "research" ? { steps: [], text: reportOf(brief, progress) } : progress;
          await this.store.settle(job, run, end, outcome);
        } else if (goesOn || this.isStopping) {
          await this.store.release(run, progress, new Date(Date.now() + waitMs));
        }
      },
      () => this.isStopping,
      // Its lease runs out, and then another run goes on with it.
      (error) => this.logger.error(`Could not save the end of subtask ${run.id}: ${String(error)}`),
    );
  }

  /** What is under way, for the model. A reply can be written without knowing it. */
  private async describe(userId: string): Promise<string> {
    try {
      const jobs = await this.store.open(userId);
      return describeWork(jobs, jobs.length > 0 ? await this.store.subtasks(jobs) : []);
    } catch (error) {
      this.logger.warn(`Could not tell what is under way: ${String(error)}`);
      return "It is not known what is under way right now.";
    }
  }
}

function secondsSince(date: Date): number {
  return Math.round((Date.now() - date.getTime()) / 1000);
}

function failed(failure: ReplyFailure): RunOutcome {
  return { status: "failed", failure };
}
