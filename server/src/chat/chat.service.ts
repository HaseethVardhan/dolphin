import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";

import { runAgent } from "../agent-core/index.ts";
import { MemoryService } from "../memory/memory.service.ts";
import {
  type AssistantMessage,
  type ChatMessage,
  type MessageRow,
  progressOf,
  toChatMessage,
  toHistory,
  toReply,
} from "./chat-message.ts";
import { ChatStore, type ReplyOutcome } from "./chat.store.ts";
import { type ReplyEvent, ReplyRun } from "./reply-run.ts";

const SAVE_EVERY_MS = 500;
/** Renewing also tells a run that another server has paused or stopped its reply. */
const RENEW_EVERY_MS = 3_000;
const LOOK_FOR_ABANDONED_EVERY_MS = 5_000;
const CHECK_OTHER_SERVER_EVERY_MS = 1_000;
const FINISH_TRIES = 5;

/**
 * Writes replies in the background, so a reply does not depend on the app staying connected.
 * The database is always at most half a second behind, and holds all another server needs to go on.
 */
@Injectable()
export class ChatService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(ChatService.name);
  private readonly runs = new Map<string, ReplyRun>();
  private readonly changes = new Map<string, Promise<unknown>>();
  private recoveryTimer: NodeJS.Timeout | undefined;
  private isStopping = false;

  constructor(
    @Inject(ChatStore) private readonly store: ChatStore,
    @Inject(MemoryService) private readonly memory: MemoryService,
  ) {}

  onApplicationBootstrap(): void {
    void this.recover();
    this.recoveryTimer = setInterval(() => void this.recover(), LOOK_FOR_ABANDONED_EVERY_MS);
    this.recoveryTimer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.isStopping = true;
    clearInterval(this.recoveryTimer);
    await Promise.all([...this.runs.values()].map((run) => this.suspend(run)));
  }

  async page(userId: string, options: { before?: number; limit: number }) {
    const { rows, nextBefore } = await this.store.page(userId, options);
    return { messages: rows.map((row) => this.describe(row)), nextBefore };
  }

  async find(userId: string, id: string): Promise<ChatMessage | null> {
    const row = await this.store.find(userId, id);
    return row && this.describe(row);
  }

  send(
    userId: string,
    message: { id: string; replyId: string; text: string },
  ): Promise<ChatMessage[]> {
    return this.change(userId, async () => {
      const runId = randomUUID();
      const rows = await this.store.send(userId, message, runId);
      await this.stopLostRuns(userId);
      return rows.map((row) => this.startIfOurs(row, runId));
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

  resume(userId: string, id: string): Promise<ChatMessage> {
    return this.change(userId, async () => {
      const runId = randomUUID();
      const row = await this.store.resume(userId, id, runId);
      await this.stopLostRuns(userId);
      return this.startIfOurs(row, runId);
    });
  }

  replace(userId: string, id: string, newId: string): Promise<ChatMessage> {
    return this.change(userId, async () => {
      const runId = randomUUID();
      const row = await this.store.replace(userId, id, newId, runId);
      await this.stopLostRuns(userId);
      return this.startIfOurs(row, runId);
    });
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
      if (!row) return;
      const reply = toReply(row, progressOf(row));
      const added = last && addedText(last, reply);
      if (added === null) yield { type: "reply", reply };
      else if (added) yield { type: "text", text: added };
      if (row.status !== "working") return;
      last = reply;
      await delay(CHECK_OTHER_SERVER_EVERY_MS, undefined, { signal });
    }
  }

  private describe(row: MessageRow): ChatMessage {
    const run = this.runs.get(row.id);
    return run && isWrittenBy(row, run) ? run.snapshot() : toChatMessage(row);
  }

  /** Another server may be writing the reply already, when the app sent its request twice. */
  private startIfOurs(row: MessageRow, runId: string): ChatMessage {
    if (row.runId === runId && !this.isStopping) this.start(row, runId);
    return this.describe(row);
  }

  private start(row: MessageRow, runId: string): void {
    const run = new ReplyRun(row, runId);
    this.runs.set(run.id, run);
    run.done = this.write(run).finally(() => {
      this.runs.delete(run.id);
      run.end();
    });
  }

  private async write(run: ReplyRun): Promise<void> {
    const startedAt = Date.now();
    const tokens = { input: 0, output: 0 };
    let outcome: ReplyOutcome | null = null;
    const stopSaving = this.keepSaving(run);

    try {
      const historyRows = await this.store.history(run.row);
      const history = toHistory(historyRows);
      const userRows = historyRows.filter((row) => row.role === "user");
      const currentUserRow = userRows.at(-1);
      const previousUserRow = userRows.length >= 2 ? userRows.at(-2) : undefined;
      const { timeZone, memoryContext, memoryAccess } = await this.memory.prepareReplyContext(
        run.userId,
        {
          currentUserMessageId: currentUserRow?.id,
          previousUserMessage: previousUserRow?.text,
        },
      );
      const { progress, userId, controller } = run;
      const events = runAgent({
        history,
        progress,
        userId,
        timeZone,
        memoryContext,
        memoryAccess,
        signal: controller.signal,
      });
      for await (const event of events) {
        run.apply(event);
        switch (event.type) {
          case "step":
            tokens.input += event.usage.inputTokens ?? 0;
            tokens.output += event.usage.outputTokens ?? 0;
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
        }
      }
    } catch (error) {
      this.logger.error(`Reply ${run.id} broke off`, stackOf(error));
      if (!run.controller.signal.aborted) outcome = { status: "failed", failure: "internal" };
    }

    await stopSaving();
    await this.saveLast(run, outcome);
    if (outcome?.status === "finished") {
      this.memory.onReplyFinished(run.userId, run.id);
    }
    this.logger.log(
      `Reply ${run.id} ${outcome?.status ?? "suspended"} after ${Date.now() - startedAt} ms, ${tokens.input} tokens in, ${tokens.output} out`,
    );
  }

  /** Saves while the reply is written, until the returned function is called. */
  private keepSaving(run: ReplyRun): () => Promise<void> {
    let saved = run.progress;
    let savedAt = Date.now();
    let saving: Promise<void> | null = null;

    const save = async () => {
      const { progress } = run;
      if (progress === saved && Date.now() - savedAt < RENEW_EVERY_MS) return;
      const { steps, text } = progress;
      try {
        const isOurs = await this.store.save(run, {
          text,
          ...(steps !== saved.steps && { steps }),
        });
        saved = progress;
        savedAt = Date.now();
        if (!isOurs) run.controller.abort();
      } catch (error) {
        this.logger.warn(`Could not save reply ${run.id} yet: ${String(error)}`);
      }
    };

    const timer = setInterval(() => {
      saving ??= save().finally(() => {
        saving = null;
      });
    }, SAVE_EVERY_MS);

    return async () => {
      clearInterval(timer);
      await saving;
    };
  }

  /** The last save matters most, so it is tried again while the database is away. */
  private async saveLast(run: ReplyRun, outcome: ReplyOutcome | null): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const { progress } = run;
        const isSaved = outcome
          ? await this.store.finish(run, progress, outcome)
          : this.isStopping && (await this.store.release(run, progress));
        if (!isSaved) await this.store.saveLastWords(run, progress);
        return;
      } catch (error) {
        if (attempt >= FINISH_TRIES || this.isStopping) {
          this.logger.error(`Could not save the end of reply ${run.id}`, stackOf(error));
          return;
        }
        await delay(SAVE_EVERY_MS * 2 ** attempt);
      }
    }
  }

  private async recover(): Promise<void> {
    if (this.isStopping) return;
    try {
      const claimed = await this.store.claimAbandoned();
      await Promise.all(
        claimed.map(({ id, userId, runId }) =>
          this.change(userId, async () => {
            // The user may have paused it, or moved on, since we claimed it.
            const row = await this.store.find(userId, id);
            if (!runId || !row || !isWrittenBy(row, { runId })) return;
            // Our own run can lose its lease too, while the database is away.
            await this.stopLostRuns(userId);
            this.logger.warn(`Taking over reply ${id}`);
            this.startIfOurs(row, runId);
          }),
        ),
      );
    } catch (error) {
      this.logger.warn(`Could not look for abandoned replies: ${String(error)}`);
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

function isWrittenBy(row: MessageRow, { runId }: { runId: string }): boolean {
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
