import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { waitUntil } from "@prisma/compute";

import { classifyFailure, estimateTokens, isNearlyFull, openCalls, runAgent } from "../agent-core/index.ts";
import { type Approval, approvalsOf, type Decision, isOfCall } from "../approvals/approval.ts";
import { ApprovalService } from "../approvals/approval.service.ts";
import { ApprovalStore, type Wanted } from "../approvals/approval.store.ts";
import { PluginService } from "../connectors/plugin.service.ts";
import { AttachmentService } from "../files/attachment.service.ts";
import { JobService } from "../jobs/job.service.ts";
import { toWriterInput } from "../jobs/reports.ts";
import { Buckets } from "../gate/buckets.ts";
import { MemoryService } from "../memory/memory.service.ts";
import { saidIn } from "../memory/memory.store.ts";
import { NotificationService } from "../notifications/notification.service.ts";
import type { Transaction } from "../prisma/user-lock.ts";
import { isOnlyWatching, isUnlimited } from "../usage/limits.ts";
import { UsageService } from "../usage/usage.service.ts";
import {
  type AssistantMessage,
  type ChatMessage,
  type MessageRow,
  progressOf,
  type ShownRow,
  toChatMessage,
  toHistory,
  toReply,
  withQuestionLast,
} from "./chat-message.ts";
import { ChatStore, MAX_HISTORY_ROWS, type NewMessage } from "./chat.store.ts";
import { CompactionService } from "./compaction.service.ts";
import { type ReplyEvent, ReplyRun } from "./reply-run.ts";
import { keepSaving, type ReplyOutcome, saveEnd } from "./run-lease.ts";
import { TooFast } from "./too-fast.ts";

const LOOK_FOR_ABANDONED_EVERY_MS = 5_000;
const CHECK_OTHER_SERVER_EVERY_MS = 1_000;
/** The host sleeps when nobody is connected, unless we keep it awake. No reply takes this long. */
const LONGEST_AWAKE_MS = 15 * 60_000;
/** A reply that has to wait for a summary goes on without it after this, and leaves out the oldest messages. */
const LONGEST_SUMMARY_WAIT_MS = 90_000;
/** Very short messages can be too many to load before they are too much for the model. */
const MANY_MESSAGES = MAX_HISTORY_ROWS * 0.75;
/** Nobody reads replies faster than this. Each start is a request to the model, also when the next message stops it. */
const STARTS_A_MINUTE = 12;
/** A reply that ends the server does so soon after it is loaded. */
const SUSPECT_FOR_MS = 20_000;
const TIDY_EVERY_MS = 6 * 60 * 60_000;

/**
 * Writes replies in the background, so a reply does not depend on the app staying connected.
 * The database is always about a second behind, and holds all another server needs to go on.
 */
@Injectable()
export class ChatService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(ChatService.name);
  private readonly runs = new Map<string, ReplyRun>();
  private readonly changes = new Map<string, Promise<unknown>>();
  private readonly starts = new Buckets(STARTS_A_MINUTE, STARTS_A_MINUTE / 60);
  private recoveryTimer: NodeJS.Timeout | undefined;
  private tidyTimer: NodeJS.Timeout | undefined;
  private isStopping = false;

  constructor(
    @Inject(ChatStore) private readonly store: ChatStore,
    @Inject(JobService) private readonly jobs: JobService,
    @Inject(CompactionService) private readonly compaction: CompactionService,
    @Inject(MemoryService) private readonly memory: MemoryService,
    @Inject(AttachmentService) private readonly attachments: AttachmentService,
    @Inject(PluginService) private readonly plugins: PluginService,
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(ApprovalStore) private readonly decisions: ApprovalStore,
    @Inject(NotificationService) private readonly notifications: NotificationService,
    @Inject(UsageService) private readonly usage: UsageService,
  ) {}

  onApplicationBootstrap(): void {
    this.memory.beforeDeletion((userId) => this.endAll(userId));
    void this.recover();
    this.recoveryTimer = setInterval(() => void this.recover(), LOOK_FOR_ABANDONED_EVERY_MS);
    this.recoveryTimer.unref();
    void this.tidy();
    this.tidyTimer = setInterval(() => void this.tidy(), TIDY_EVERY_MS);
    this.tidyTimer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.isStopping = true;
    clearInterval(this.recoveryTimer);
    clearInterval(this.tidyTimer);
    await Promise.all([...this.runs.values()].map((run) => this.suspend(run)));
    await this.approvals.whenDone();
  }

  async page(userId: string, options: { before?: number; limit: number }) {
    const { rows, nextBefore } = await this.store.page(userId, options);
    return { messages: rows.map((row) => this.describe(row)), nextBefore };
  }

  async find(userId: string, id: string): Promise<ChatMessage | null> {
    const row = await this.store.find(userId, id);
    return row?.role === "assistant" ? this.describe(row) : null;
  }

  send(userId: string, message: NewMessage): Promise<ChatMessage[]> {
    return this.change(userId, async () => {
      const runId = randomUUID();
      const rows = await this.store.send(userId, message, runId, (tx) => this.mayBegin(userId, tx, { replies: 1 }));
      await this.stopLostRuns(userId);
      return Promise.all(rows.map((row) => this.startIfOurs(row, runId)));
    });
  }

  pause(userId: string, id: string): Promise<ChatMessage> {
    return this.change(userId, async () => {
      const paused = await this.store.pause(userId, id);
      await this.stopLostRuns(userId);
      // The run has saved its last words by now, or finished just before the pause.
      return toChatMessage((await this.store.find(userId, id)) ?? paused);
    });
  }

  /** Trying again costs nothing of the day, because it was not the user who made it fail. */
  resume(userId: string, id: string): Promise<ChatMessage> {
    return this.change(userId, async () => {
      const runId = randomUUID();
      const row = await this.store.resume(userId, id, runId, (tx) => this.mayBegin(userId, tx));
      await this.stopLostRuns(userId);
      return this.startIfOurs(row, runId);
    });
  }

  /** What the user says to something that a reply wants to do. Once all is said, the reply goes on. */
  decide(userId: string, id: string, approvalId: string, decision: Decision): Promise<ChatMessage> {
    return this.change(userId, async () => {
      const runId = randomUUID();
      const row = await this.decisions.decide(userId, id, approvalId, decision, runId);
      await this.stopLostRuns(userId);
      return this.startIfOurs(row, runId);
    });
  }

  /**
   * Puts what Dolphin wants to do on a voice call in front of the user, and does at once what they allow for good.
   * Gives what the chat had asked and is over now. Null while a reply is being written, and then it can be tried again.
   */
  putForward(userId: string, wanted: Wanted[], mayAdd: () => boolean): Promise<{ closed: Approval[] } | null> {
    return this.change(userId, async () => {
      const runId = randomUUID();
      const put = await this.decisions.putForward(userId, wanted, runId, mayAdd);
      if (!put) return null;
      await this.stopLostRuns(userId);
      if (put.agreed) await this.startIfOurs(put.agreed, runId);
      return { closed: put.closed };
    });
  }

  replace(userId: string, id: string, newId: string): Promise<ChatMessage> {
    return this.change(userId, async () => {
      const runId = randomUUID();
      const row = await this.store.replace(userId, id, newId, runId, (tx) => this.mayBegin(userId, tx, { replies: 1 }));
      await this.stopLostRuns(userId);
      return this.startIfOurs(row, runId);
    });
  }

  /**
   * The longer work that is under way, the newest message, so the app can tell that one came by itself, and the reply that
   * waits for the user, so it can tell that they have answered it on another device.
   */
  async work(userId: string) {
    // In this order: a job that is delivered in between then shows as a message, or still as work.
    const work = await this.jobs.list(userId);
    const latest = await this.store.latest(userId);
    return { work, latestId: latest?.id ?? null, waitingId: await this.store.waitingId(userId) };
  }

  /** To the user it is one Dolphin that works, so all of it stops. */
  async stopWork(userId: string) {
    await this.jobs.stop(userId);
    return this.work(userId);
  }

  /** Everything that happens to a reply until it is no longer being written, on any server. */
  async *follow(userId: string, id: string, signal: AbortSignal): AsyncGenerator<ReplyEvent> {
    let last: AssistantMessage | null = null;

    while (!this.isStopping) {
      const run = this.runs.get(id);
      if (run?.userId === userId) {
        yield* run.follow(signal);
        last = null;
        continue;
      }

      const row = await this.store.find(userId, id);
      if (row?.role !== "assistant") return;
      const reply = toReply(row, progressOf(row));
      const added = last && addedText(last, reply);
      if (added === null) yield { type: "reply", reply };
      else if (added) yield { type: "text", text: added };
      if (row.status !== "working") return;
      last = reply;
      await delay(CHECK_OTHER_SERVER_EVERY_MS, undefined, { signal });
    }
  }

  /**
   * For what the user starts, and never for what goes on by itself. What it takes from the day is taken together with the
   * reply, so a request that is sent twice counts once.
   */
  private async mayBegin(userId: string, tx: Transaction, amounts?: { replies: number }): Promise<void> {
    const waitS = this.starts.take(userId);
    if (waitS > 0 && !isOnlyWatching() && !isUnlimited(userId)) throw new TooFast(waitS);
    await this.usage.mayBegin(userId, tx);
    if (amounts) await this.usage.take(tx, userId, amounts);
  }

  /** Before everything of a user is deleted. A reply that goes on could save something after that, such as a reminder. */
  private endAll(userId: string): Promise<void> {
    return this.change(userId, async () => {
      await this.store.stopOpen(userId);
      await this.stopLostRuns(userId);
    });
  }

  private describe(row: ShownRow): ChatMessage {
    const run = this.runs.get(row.id);
    return run && isWrittenBy(row, run) ? run.snapshot() : toChatMessage(row);
  }

  /** Another server may be writing the reply already, when the app sent its request twice. */
  private async startIfOurs(row: MessageRow, runId: string): Promise<ChatMessage> {
    if (row.runId === runId) {
      if (!this.isStopping) this.start(row, runId);
      // Otherwise the next server would wait for the lease to run out.
      else await this.store.release({ id: row.id, runId }, progressOf(row));
    }
    return this.describe(row);
  }

  private start(row: MessageRow, runId: string): void {
    const run = new ReplyRun(row, runId);
    this.runs.set(run.id, run);
    run.done = this.write(run).finally(() => {
      this.runs.delete(run.id);
      run.end();
      // An answer may have waited for this reply to end.
      waitUntil(this.jobs.look());
    });
    waitUntil(run.done, { signal: AbortSignal.timeout(LONGEST_AWAKE_MS) });
  }

  private async write(run: ReplyRun): Promise<void> {
    const startedAt = Date.now();
    const tokens = { input: 0, output: 0 };
    let outcome: ReplyOutcome | null = null;
    let isFull = false;
    const stopSaving = keepSaving(
      run,
      (changed) => this.store.save(run, changed),
      (error) => this.logger.warn(`Could not save reply ${run.id} yet: ${String(error)}`),
    );

    try {
      const { summary, rows: unread } = await this.store.history(run.row);
      const rows = await this.attachments.readAll(unread, run.controller.signal);
      const history = toHistory(withQuestionLast(rows), summary);
      isFull = rows.length >= MANY_MESSAGES || isNearlyFull(estimateTokens(history));
      const userRows = rows.filter((row) => row.role === "user");
      const { userId, controller } = run;
      const [{ timeZone, memoryContext, memoryAccess }, connected, budget] = await Promise.all([
        this.memory.prepareReplyContext(userId, {
          currentUserMessageId: userRows.at(-1)?.id,
          saidAt: userRows.at(-1)?.createdAt,
          previousUserMessage: userRows.at(-2)?.text,
          replyId: run.id,
        }),
        this.plugins.connectedTo(userId),
        this.usage.budgetFor(userId),
      ]);
      const before = rows[rows.map(({ role }) => role).lastIndexOf("user") - 1];
      const open = (approval?: Approval) =>
        this.plugins.open(connected, {
          requestId: userRows.at(-1)?.id ?? run.id,
          timeZone,
          userMessages: userRows.map(({ text }) => text),
          lastReply: before?.role === "assistant" ? saidIn(before) : undefined,
          approvedRecipients: [...rows.flatMap(approvalsOf), ...run.approvals].flatMap(({ status, recipients }) =>
            status === "approved" ? recipients : [],
          ),
          approval,
          // What the user has agreed to is not called back in the middle.
          signal: approval ? new AbortController().signal : controller.signal,
          onUse: (connectionId) => this.store.tagSourceConnection(run.id, userId, connectionId),
        });
      const plugins = open();

      // Once around for each time that Dolphin wants to do something that turns out to need no answer.
      while (outcome === null) {
        if (!(await this.approvals.settle(run, open, () => run.show()))) break;
        if (openCalls(run.progress.steps).length > 0) {
          if (await this.approvals.ask(run, plugins, timeZone)) outcome = { status: "waiting" };
          continue;
        }
        // The call that asked for it hears what came of it, and says so.
        if (isOfCall(run.approvals)) {
          outcome = { status: "finished" };
          break;
        }
        const events = runAgent({
          history,
          progress: run.progress,
          userId,
          timeZone,
          memoryContext,
          memoryAccess,
          ...plugins,
          needsApproval: (call) => this.approvals.isNeeded(run, call, plugins),
          signal: controller.signal,
          budget,
          compact: async () => {
            await this.waitForSummary(run);
            isFull = false;
            const shorter = await this.store.history(run.row);
            return toHistory(withQuestionLast(shorter.rows), shorter.summary);
          },
          // An answer to longer work is written again from the same reports.
          ...(toWriterInput(history, run.progress) ?? { desk: () => this.jobs.deskFor(run) }),
        });
        let isWaiting = false;
        for await (const event of events) {
          run.apply(event);
          switch (event.type) {
            case "step":
              tokens.input += event.usage.inputTokens ?? 0;
              tokens.output += event.usage.outputTokens ?? 0;
              isFull ||= isNearlyFull((event.usage.inputTokens ?? 0) + (event.usage.outputTokens ?? 0));
              break;
            case "retrying":
              this.logger.warn(
                `Reply ${run.id}: ${event.failure.message}. Try ${event.attempt} is next.`,
              );
              break;
            case "failed":
              this.logger.error(`Reply ${run.id} failed: ${event.failure.message}`);
              outcome = { status: "failed", failure: event.failure.reason };
              break;
            case "finished":
              outcome = { status: "finished" };
              break;
            case "waiting":
              isWaiting = true;
              break;
          }
        }
        if (!isWaiting) break;
      }
    } catch (error) {
      if (!run.controller.signal.aborted) {
        this.logger.error(`Reply ${run.id} broke off`, stackOf(error));
        outcome = { status: "failed", failure: classifyFailure(error).reason };
      }
    }

    await stopSaving();
    const isSaved = await this.saveLast(run, outcome);
    if (outcome?.status === "finished") {
      this.memory.onReplyFinished(run.userId, run.id);
    }
    // Otherwise the user has moved on, or another run goes on with it.
    if (outcome && isSaved) this.notify(run, outcome);
    this.logger.log(
      `Reply ${run.id} ${outcome?.status ?? "suspended"} after ${Date.now() - startedAt} ms, ${tokens.input} tokens in, ${tokens.output} out`,
    );
    // Before it has to be, so that hardly any reply ever waits for it.
    if (isFull && !this.isStopping) {
      waitUntil(this.compaction.compact(run.userId, true), { signal: AbortSignal.timeout(LONGEST_AWAKE_MS) });
    }
  }

  /** For someone who has put the phone away. What was said stays in the chat: this goes through Apple and Google. */
  private notify({ id, userId, approvals }: Pick<ReplyRun, "id" | "userId" | "approvals">, { status }: ReplyOutcome): void {
    if (status === "waiting") return this.approvals.notify(userId, approvals);
    // It holds no answer, and Dolphin says on the line that it is done.
    if (status === "finished" && isOfCall(approvals)) return;
    this.notifications.tell(userId, {
      kind: "answers",
      url: "/chat",
      tag: id,
      ...(status === "finished"
        ? { title: "Dolphin replied", body: "Your answer is in the chat." }
        : { title: "Dolphin could not reply", body: "Open the chat to try again." }),
    });
  }

  /** Ends early when the reply is paused or stopped. The summary is written all the same. */
  private async waitForSummary({ id, userId, controller }: ReplyRun): Promise<void> {
    this.logger.log(`Reply ${id} waits for a summary of the chat`);
    const isOver = new AbortController();
    const signal = AbortSignal.any([controller.signal, isOver.signal]);
    await Promise.race([
      this.compaction.compact(userId),
      delay(LONGEST_SUMMARY_WAIT_MS, undefined, { signal }),
    ]).finally(() => isOver.abort());
  }

  /** False when the reply is no longer ours, or could not be saved. */
  private async saveLast(run: ReplyRun, outcome: ReplyOutcome | null): Promise<boolean> {
    let isSaved = false;
    await saveEnd(
      async () => {
        const { progress } = run;
        isSaved = outcome
          ? await this.store.finish(run, progress, outcome, run.approvals)
          : this.isStopping && (await this.store.release(run, progress));
        if (!isSaved) await this.store.saveLastWords(run, progress);
      },
      () => this.isStopping,
      (error) => this.logger.error(`Could not save the end of reply ${run.id}`, stackOf(error)),
    );
    return isSaved;
  }

  private async recover(): Promise<void> {
    if (this.isStopping) return;
    try {
      const claimed = await this.store.claimAbandoned([...this.runs.keys()], !this.isTryingSuspect());
      await Promise.all(
        claimed.map(({ id, userId, runId, status }) =>
          this.change(userId, async () => {
            if (status === "failed") return this.notify({ id, userId, approvals: [] }, { status, failure: "interrupted" });
            // The user may have paused it, or moved on, since we claimed it.
            const row = await this.store.find(userId, id);
            if (!runId || !row || !isWrittenBy(row, { runId })) return;
            this.logger.warn(`Taking over reply ${id}`);
            await this.startIfOurs(row, runId);
          }),
        ),
      );
    } catch (error) {
      this.logger.warn(`Could not look for abandoned replies: ${String(error)}`);
    }
  }

  /** Whether a reply that may have ended a server before has just begun here. The next one waits until it is through that. */
  private isTryingSuspect(): boolean {
    return [...this.runs.values()].some(
      ({ row: { recoveries, updatedAt } }) => recoveries > 1 && Date.now() - updatedAt.getTime() < SUSPECT_FOR_MS,
    );
  }

  private async tidy(): Promise<void> {
    this.starts.tidy();
    try {
      const deleted = await this.store.deleteReplaced();
      if (deleted > 0) this.logger.log(`Deleted ${deleted} replies that were replaced long ago`);
    } catch (error) {
      this.logger.warn(`Could not delete replies that were replaced: ${String(error)}`);
    }
  }

  private async suspend(run: ReplyRun): Promise<void> {
    run.controller.abort();
    await run.done;
  }

  /**
   * Ends our runs whose reply was paused, stopped or given to another run, here or on another server.
   * Each has saved its last words when this returns, so the next run can read them.
   */
  private async stopLostRuns(userId: string): Promise<void> {
    const ours = [...this.runs.values()].filter((run) => run.userId === userId);
    await Promise.all(
      ours.map(async (run) => {
        const row = await this.store.find(userId, run.id);
        if (!row || !isWrittenBy(row, run)) await this.suspend(run);
      }),
    );
  }

  /** One change at a time for each user, so runs start and stop in the order the user asked. */
  private async change<T>(userId: string, apply: () => Promise<T>): Promise<T> {
    const previous = this.changes.get(userId);
    const change = (async () => {
      await previous?.catch(() => {});
      return apply();
    })();
    this.changes.set(userId, change);
    try {
      return await change;
    } finally {
      if (this.changes.get(userId) === change) this.changes.delete(userId);
    }
  }
}

function isWrittenBy(row: Pick<MessageRow, "status" | "runId">, { runId }: { runId: string }): boolean {
  return row.status === "working" && row.runId === runId;
}

/** What was written since, or null when more than the text has changed. */
function addedText(before: AssistantMessage, after: AssistantMessage): string | null {
  const isLonger = after.text.startsWith(before.text);
  const isSameOtherwise =
    JSON.stringify({ ...before, text: "" }) === JSON.stringify({ ...after, text: "" });
  return isLonger && isSameOtherwise ? after.text.slice(before.text.length) : null;
}

function stackOf(error: unknown): string | undefined {
  return error instanceof Error ? error.stack : String(error);
}
