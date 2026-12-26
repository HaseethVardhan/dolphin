import { randomUUID } from "node:crypto";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { z } from "zod";

import { LONGEST_SUMMARY } from "../chat/summary.ts";
import { PrismaService } from "../prisma.service.ts";
import { runBackgroundJson, runBackgroundText } from "./memory-llm.ts";
import { MemoryStore } from "./memory.store.ts";
import { estimateTextTokens, MEMORY_LIMITS, SEMANTIC_CATEGORIES } from "./memory.types.ts";

const EXTRACT_QUEUE = "dolphin-memory-extract";
const EPISODES_QUEUE = "dolphin-memory-episodes";
const SCRUB_QUEUE = "dolphin-memory-scrub";
const REMINDER_POLL_MS = 30_000;
/** A chat is hardly ever summarized twice in a row, so this is more than it takes. */
const MOST_SCRUBS = 3;
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

const extractionSchema = z.object({
  semantic: z
    .array(
      z.object({
        action: z.enum(["add", "replace", "skip"]).default("add"),
        category: z.enum(SEMANTIC_CATEGORIES).default("fact"),
        key: z.string().trim().min(1).max(80),
        value: z.string().trim().min(1).max(500),
        content: z.string().trim().min(1).max(2_000),
        importance: z.number().int().min(1).max(5).default(3),
        pinned: z.boolean().optional(),
        expiresAt: z.string().optional(),
      }),
    )
    .default([]),
  procedural: z
    .array(
      z.object({
        action: z.enum(["add", "replace", "skip"]).default("add"),
        replaceId: z.string().uuid().optional(),
        content: z.string().trim().min(1).max(2_000),
        trigger: z.string().trim().min(1).max(200).default("always"),
        importance: z.number().int().min(1).max(5).default(4),
      }),
    )
    .default([]),
});

const episodesSchema = z.object({
  episodes: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(120),
        summary: z.string().trim().min(1).max(2_000),
        startedAt: z.string(),
        endedAt: z.string(),
        outcome: z.string().trim().max(500).optional(),
        importance: z.number().int().min(1).max(5).default(3),
        extendEpisodeId: z.string().uuid().optional(),
      }),
    )
    .default([]),
});

const scrubSchema = z.object({
  summary: z.string().trim().max(LONGEST_SUMMARY),
  episodes: z
    .array(
      z.object({
        id: z.string().uuid(),
        content: z.string().trim().min(1).max(2_000),
      }),
    )
    .default([]),
});

const SENSITIVE_PATTERN = /\b(otp|one[- ]time password|cvv|pin number|password|passcode|card number|\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4})\b/i;

type ExtractPayload = { userId: string; replyId: string };
type EpisodesPayload = { userId: string };
type ScrubPayload = { userId: string; forgottenTexts: string[] };

/**
 * Runs background memory jobs with BullMQ + Redis when `REDIS_URL` is configured.
 * Falls back to serialized in-process queues if `REDIS_URL` is not yet set,
 * so development and testing work smoothly before Redis credentials are added.
 */
@Injectable()
export class MemoryJobsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(MemoryJobsService.name);
  private redis: IORedis | null = null;
  private extractQueue: Queue<ExtractPayload> | null = null;
  private episodesQueue: Queue<EpisodesPayload> | null = null;
  private scrubQueue: Queue<ScrubPayload> | null = null;
  private workers: Worker[] = [];
  private initialReminderTimer: NodeJS.Timeout | undefined;
  private reminderTimer: NodeJS.Timeout | undefined;
  private readonly localChains = new Map<string, Promise<unknown>>();
  private isStopping = false;
  private readonly shutdown = new AbortController();

  constructor(
    @Inject(MemoryStore) private readonly store: MemoryStore,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  onApplicationBootstrap(): void {
    const redisUrl = (process.env.REDIS_URL || "").trim();
    if (redisUrl) {
      this.startBullMq(redisUrl);
    } else {
      this.logger.warn(
        "REDIS_URL is not set. Memory background jobs will run in-process (serialized per user).",
      );
    }

    // Postgres holds reminder truth, so checking shortly after boot + interval survives restarts reliably.
    this.initialReminderTimer = setTimeout(() => void this.processDueReminders(), 2_000);
    this.initialReminderTimer.unref();
    this.reminderTimer = setInterval(() => void this.processDueReminders(), REMINDER_POLL_MS);
    this.reminderTimer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.isStopping = true;
    // The chat waits for this before it hands its replies to the next server. BullMQ tries a job again.
    this.shutdown.abort();
    clearTimeout(this.initialReminderTimer);
    clearInterval(this.reminderTimer);
    await Promise.all(this.workers.map((w) => w.close().catch(() => {})));
    await Promise.all(
      [this.extractQueue, this.episodesQueue, this.scrubQueue]
        .filter((q): q is Queue => Boolean(q))
        .map((q) => q.close().catch(() => {})),
    );
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
    await Promise.allSettled([...this.localChains.values()]);
  }

  /** Enqueues post-reply extraction & checks whether there is enough new chat for episodes. */
  async enqueueAfterReply(userId: string, replyId: string): Promise<void> {
    if (this.isStopping) return;
    if (this.extractQueue && this.episodesQueue) {
      await Promise.all([
        this.extractQueue.add(
          "extract",
          { userId, replyId },
          {
            jobId: `extract-${replyId}`,
            attempts: 3,
            backoff: { type: "exponential", delay: 2_000 },
            removeOnComplete: 100,
            removeOnFail: 100,
          },
        ),
        this.episodesQueue.add(
          "episodes",
          { userId },
          {
            jobId: `episodes-${userId}`,
            attempts: 3,
            backoff: { type: "exponential", delay: 5_000 },
            removeOnComplete: true,
            removeOnFail: 100,
          },
        ),
      ]).catch((error) => {
        this.logger.warn(`Failed to enqueue memory job: ${error instanceof Error ? error.message : String(error)}`);
      });
      return;
    }

    // In-process fallback (non-blocking to user reply, serialized per user).
    this.runInProcess(userId, async () => {
      await this.runExtract({ userId, replyId });
      await this.runEpisodes({ userId });
    });
  }

  /** Enqueues scrubbing references to forgotten memories from the summary and episodes. */
  async enqueueScrub(userId: string, forgottenTexts: string[]): Promise<void> {
    if (forgottenTexts.length === 0 || this.isStopping) return;
    if (this.scrubQueue) {
      await this.scrubQueue
        .add(
          "scrub",
          { userId, forgottenTexts },
          {
            attempts: 3,
            backoff: { type: "exponential", delay: 2_000 },
            removeOnComplete: 100,
            removeOnFail: 100,
          },
        )
        .catch((error) => {
          this.logger.warn(`Failed to enqueue scrub job: ${error instanceof Error ? error.message : String(error)}`);
        });
      return;
    }

    this.runInProcess(userId, () => this.runScrub({ userId, forgottenTexts }));
  }

  /** Nobody waits for these, so one that fails must not take the server down with it. */
  private runInProcess(userId: string, work: () => Promise<void>): void {
    this.runSerialized(userId, work).catch((error) => {
      this.logger.warn(`Memory job failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  private startBullMq(redisUrl: string): void {
    try {
      this.redis = new IORedis(redisUrl, {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      });
      this.redis.on("error", (err) => {
        this.logger.warn(`Redis error: ${err.message}`);
      });

      const connection = this.redis;
      this.extractQueue = new Queue<ExtractPayload>(EXTRACT_QUEUE, { connection });
      this.episodesQueue = new Queue<EpisodesPayload>(EPISODES_QUEUE, { connection });
      this.scrubQueue = new Queue<ScrubPayload>(SCRUB_QUEUE, { connection });

      this.workers = [
        new Worker<ExtractPayload>(
          EXTRACT_QUEUE,
          (job) => this.runSerialized(job.data.userId, () => this.runExtract(job.data)),
          { connection, concurrency: 2 },
        ),
        new Worker<EpisodesPayload>(
          EPISODES_QUEUE,
          (job) => this.runSerialized(job.data.userId, () => this.runEpisodes(job.data)),
          { connection, concurrency: 1 },
        ),
        new Worker<ScrubPayload>(
          SCRUB_QUEUE,
          (job) => this.runSerialized(job.data.userId, () => this.runScrub(job.data)),
          { connection, concurrency: 1 },
        ),
      ];

      for (const worker of this.workers) {
        worker.on("failed", (job, err) => {
          this.logger.warn(`Memory job ${job?.name} failed: ${err.message}`);
        });
      }
      this.logger.log("BullMQ memory workers started with Redis.");
    } catch (error) {
      this.logger.warn(
        `Could not start BullMQ (${error instanceof Error ? error.message : String(error)}). Falling back to in-process execution.`,
      );
      this.redis = null;
      this.extractQueue = null;
      this.episodesQueue = null;
      this.scrubQueue = null;
      this.workers = [];
    }
  }

  /**
   * Guarantees one user's background memory jobs execute strictly one at a time, in order—
   * both in-process and across server replicas when Redis is configured.
   */
  private async runSerialized<T>(userId: string, work: () => Promise<T>): Promise<T> {
    const prev = this.localChains.get(userId);
    const next = (async () => {
      await prev?.catch(() => {});
      if (!this.redis) {
        return work();
      }
      const lockKey = `dolphin:memory:lock:${userId}`;
      const token = randomUUID();
      const acquired = await this.acquireRedisLock(lockKey, token, 180_000, 15_000);
      if (!acquired) {
        throw new Error(`Memory lock busy for user ${userId}; will retry.`);
      }
      try {
        return await work();
      } finally {
        await this.releaseRedisLock(lockKey, token);
      }
    })();
    this.localChains.set(userId, next);
    try {
      return await next;
    } finally {
      if (this.localChains.get(userId) === next) {
        this.localChains.delete(userId);
      }
    }
  }

  private async acquireRedisLock(
    key: string,
    token: string,
    ttlMs: number,
    waitMs: number,
  ): Promise<boolean> {
    if (!this.redis) return true;
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      const ok = await this.redis.set(key, token, "PX", ttlMs, "NX");
      if (ok === "OK") return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  }

  private async releaseRedisLock(key: string, token: string): Promise<void> {
    if (!this.redis) return;
    const script =
      'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
    await this.redis.eval(script, 1, key, token).catch(() => {});
  }

  /** Post-reply job: extract semantic facts & procedural corrections from the latest exchange. */
  async runExtract({ userId, replyId }: ExtractPayload): Promise<void> {
    if (!process.env.LLM_API_KEY) return;
    const { userMessage, assistantMessage } = await this.store.getLatestExchange(userId, replyId);
    if (!userMessage || !assistantMessage) return;

    const existing = await this.store.listForExtraction(userId);
    const existingSemanticList = existing.semantic.map((m) => ({
      id: m.id,
      key: m.data.key,
      category: m.data.category,
      value: m.data.value,
      content: m.content,
    }));
    const existingRulesList = existing.procedural.map((m) => ({
      id: m.id,
      trigger: m.data.trigger,
      content: m.content,
    }));

    const system = [
      "You extract durable long-term memories from a user-assistant exchange for Dolphin.",
      "Rules:",
      "1. Save ONLY what will help in future conversations (facts, identity, preferences, goals, behavioural rules/corrections).",
      "2. Facts and rules MUST come from what the USER said, NOT from Dolphin's suggestions.",
      "3. Write `content` in the user's OWN language and script (e.g. Hinglish stays Hinglish, English stays English, Telugu stays Telugu).",
      "4. Use fixed short English `key` labels (e.g. diet, name, city, job, allergies, friend_rohan) so updates match across languages.",
      "5. If a fact replaces an existing key with a new value, output action='replace' with the SAME key.",
      "6. If already saved identically (including by a tool call during this reply), output action='skip' or omit it.",
      "7. NEVER create reminders or tasks here (reminders are only saved by the `remember` tool).",
      "8. NEVER save passwords, OTPs, PINs, CVVs, or card numbers.",
      "9. For procedural rules, if a new rule conflicts with an existing rule, set action='replace' and include `replaceId`.",
      'Return ONLY valid JSON: {"semantic": [...], "procedural": [...]}. If nothing new to save, return {"semantic": [], "procedural": []}.',
    ].join("\n");

    const prompt = [
      `Existing semantic memories:\n${JSON.stringify(existingSemanticList)}`,
      `Existing procedural rules:\n${JSON.stringify(existingRulesList)}`,
      `User message:\n${userMessage.text}`,
      `Dolphin reply:\n${assistantMessage.text}`,
    ].join("\n\n");

    try {
      const parsed = await runBackgroundJson(system, prompt, extractionSchema, {
        signal: this.shutdown.signal,
      });
      const sourceMessageIds = [userMessage.id, assistantMessage.id];

      for (const item of parsed.semantic) {
        if (item.action === "skip") continue;
        if (SENSITIVE_PATTERN.test(item.content) || SENSITIVE_PATTERN.test(item.value)) {
          this.logger.warn(`Skipped sensitive semantic memory candidate for user ${userId}`);
          continue;
        }
        await this.store.saveMemory(
          userId,
          {
            type: "semantic",
            content: item.content,
            category: item.category,
            key: item.key,
            value: item.value,
            importance: item.importance,
            pinned: item.pinned,
            expiresAt: item.expiresAt,
          },
          sourceMessageIds,
        );
      }

      for (const rule of parsed.procedural) {
        if (rule.action === "skip") continue;
        if (SENSITIVE_PATTERN.test(rule.content)) continue;
        if (rule.action === "replace" && rule.replaceId) {
          await this.store.replaceProcedural(
            userId,
            rule.replaceId,
            rule.content,
            rule.trigger,
            sourceMessageIds,
          );
        } else {
          await this.store.saveMemory(
            userId,
            {
              type: "procedural",
              content: rule.content,
              trigger: rule.trigger,
              importance: rule.importance,
            },
            sourceMessageIds,
          );
        }
      }
    } catch (error) {
      this.logger.warn(
        `Memory extract failed for reply ${replyId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  /**
   * Episodic job (spec Section 7.2):
   * - When 30+ messages have not been read for episodes OR they exceed ~8,000 tokens,
   *   take the oldest 10 of them.
   * - Extract zero, one, or several episodes (extending the latest episode if the topic continues).
   * - Messages are NEVER deleted.
   *
   * The short-term context (spec Section 3) is not kept here: `CompactionService` summarizes a chat once
   * the model can no longer read all of it.
   */
  async runEpisodes({ userId }: EpisodesPayload): Promise<void> {
    if (!process.env.LLM_API_KEY) return;
    const messages = await this.store.getMessagesForEpisodes(userId);
    if (messages.length === 0) return;

    const totalTokens = messages.reduce(
      (sum, m) => sum + estimateTextTokens(m.text),
      0,
    );
    const shouldRun =
      messages.length >= MEMORY_LIMITS.episodeTriggerCount ||
      totalTokens > MEMORY_LIMITS.episodeTriggerTokens;
    if (!shouldRun) return;

    const batchCount = Math.min(MEMORY_LIMITS.episodeBatchSize, Math.max(1, messages.length - 1));
    const batch = messages.slice(0, batchCount);
    const lastInBatch = batch.at(-1)!;
    const existingEpisodes = await this.store.listEpisodic(userId);
    const recentEpisode = existingEpisodes[0] ?? null;

    const transcript = batch
      .map((m) => `[${m.createdAt.toISOString()}] ${m.role === "user" ? "User" : "Dolphin"}: ${m.text}`)
      .join("\n");

    const system = [
      "You maintain Dolphin's episodic memories of a long chat with the user.",
      "Rules:",
      "1. Preserve topics, decisions, open questions, names, numbers, and dates.",
      "2. Write episodes in the SAME language and style the user used (e.g. Hinglish stays Hinglish).",
      "3. From this batch, extract zero, one, or several episodic memories for meaningful events, plans, or discussions.",
      "4. If a topic directly continues the latest existing episode, set `extendEpisodeId` to that episode's ID and update its summary/endedAt/outcome.",
      "5. NEVER include passwords, OTPs, or card numbers.",
      'Return ONLY valid JSON: {"episodes": [{"title": "...", "summary": "...", "startedAt": "ISO", "endedAt": "ISO", "outcome": "...", "importance": 1-5, "extendEpisodeId": "optional uuid"}]}.',
    ].join("\n");

    const prompt = [
      recentEpisode
        ? `Latest existing episode (extend if continuing same topic):\n${JSON.stringify({
            id: recentEpisode.id,
            title: recentEpisode.data.title,
            startedAt: recentEpisode.data.startedAt,
            endedAt: recentEpisode.data.endedAt,
            outcome: recentEpisode.data.outcome,
            summary: recentEpisode.content,
          })}`
        : "Latest existing episode: (none)",
      `Next ${batch.length} messages:\n${transcript}`,
    ].join("\n\n");

    try {
      const parsed = await runBackgroundJson(system, prompt, episodesSchema, {
        timeoutMs: 90_000,
        signal: this.shutdown.signal,
      });
      const sourceIds = batch.map((m) => m.id);

      for (const ep of parsed.episodes) {
        if (SENSITIVE_PATTERN.test(ep.summary)) continue;
        await this.store.saveEpisodic(userId, ep, sourceIds);
      }

      await this.store.saveEpisodeProgress(userId, lastInBatch.position);
      this.logger.log(`Read ${batch.length} messages and saved ${parsed.episodes.length} episode(s) for ${userId}`);
    } catch (error) {
      this.logger.warn(
        `Episode job failed for ${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  /** Removes references to forgotten memories from the summary of the chat and episodic memories. */
  async runScrub({ userId, forgottenTexts }: ScrubPayload, tries = 1): Promise<void> {
    if (!process.env.LLM_API_KEY || forgottenTexts.length === 0) return;
    const [summary, episodes] = await Promise.all([
      this.store.getSummary(userId),
      this.store.listEpisodic(userId),
    ]);
    if (!summary?.text && episodes.length === 0) return;

    const system = [
      "The user asked to permanently forget specific memories.",
      "Remove EVERY reference to the forgotten information from the summary of the chat and from any episodic memory that mentions it.",
      "Keep all unrelated facts untouched and keep the same language and style.",
      "Only include episodes in the output array whose text actually changed.",
      'Return ONLY valid JSON: {"summary": "updated summary", "episodes": [{"id": "uuid", "content": "updated content"}]}.',
    ].join("\n");

    const prompt = [
      `Forgotten memories to remove:\n${forgottenTexts.map((t) => `- ${t}`).join("\n")}`,
      `Current summary of the chat:\n${summary?.text ?? ""}`,
      `Current episodic memories:\n${JSON.stringify(episodes.map((e) => ({ id: e.id, content: e.content })))}`,
    ].join("\n\n");

    try {
      const parsed = await runBackgroundJson(system, prompt, scrubSchema, {
        signal: this.shutdown.signal,
      });
      for (const ep of parsed.episodes) {
        await this.store.updateEpisodicContent(userId, ep.id, ep.content);
      }
      if (summary?.text && parsed.summary !== summary.text) {
        const isSaved = await this.store.replaceSummaryText(userId, summary.text, parsed.summary);
        // The chat was summarized further from what it said before, so it has to be taken out of that too.
        if (!isSaved && tries < MOST_SCRUBS) await this.runScrub({ userId, forgottenTexts }, tries + 1);
        else if (!isSaved) throw new Error("The summary of the chat keeps changing.");
      }
    } catch (error) {
      this.logger.warn(
        `Scrub job failed for ${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  /** Scans Postgres for due reminders/tasks, posts chat messages, and sends Expo push notifications. */
  async processDueReminders(): Promise<void> {
    if (this.isStopping) return;
    try {
      const due = await this.store.claimDueReminders(new Date());
      for (const item of due) {
        let messageText: string;
        if (item.needsApprovalPrompt) {
          messageText = `Approval needed for task: ${item.content}\n\nSay "approve" to proceed or "cancel" to skip.`;
        } else if (item.kind === "task" && isSummaryTask(item.content)) {
          messageText = await this.runSummaryTask(item.userId, item.content);
        } else if (item.kind === "task") {
          messageText = `Task due: ${item.content}`;
        } else {
          messageText = `Reminder: ${item.content}`;
        }

        await this.postAssistantMessage(item.userId, messageText);
        await this.sendExpoPushNotification(
          item.userId,
          item.kind === "task" ? "Dolphin Task" : "Dolphin Reminder",
          messageText.slice(0, 200),
          { memoryId: item.memoryId, kind: item.kind },
        );
      }
    } catch (error) {
      this.logger.warn(
        `Could not process due reminders: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async runSummaryTask(userId: string, instruction: string): Promise<string> {
    if (!process.env.LLM_API_KEY) {
      return `Scheduled summary task: ${instruction}`;
    }
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 3_600_000);
    const messages = await this.store.getMessagesBetween(userId, yesterday, now);
    if (messages.length === 0) {
      return "There were no messages in the last 24 hours to summarise.";
    }
    const transcript = messages
      .map((m) => `${m.role === "user" ? "User" : "Dolphin"}: ${m.text}`)
      .join("\n");
    try {
      return await runBackgroundText(
        "Summarise the user's recent chat concisely in the same language they used. Only answer the task instruction.",
        `Task: ${instruction}\n\nChat:\n${transcript}`,
        { signal: this.shutdown.signal },
      );
    } catch (error) {
      this.logger.warn(`Summary task failed: ${error instanceof Error ? error.message : String(error)}`);
      return `Scheduled summary task: ${instruction}`;
    }
  }

  private async postAssistantMessage(userId: string, text: string): Promise<void> {
    await this.prisma.db.transaction(async (tx) => {
      const lock = tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
      await tx.execute(lock.affectedCount().build());
      await tx.orm.public.ChatMessage.create({
        id: randomUUID(),
        userId,
        role: "assistant",
        text,
        status: "finished",
        steps: [],
      });
    });
  }

  private async sendExpoPushNotification(
    userId: string,
    title: string,
    body: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    const tokens = await this.store.getPushTokens(userId);
    if (tokens.length === 0) return;

    const payloads = tokens.map((row) => ({
      to: row.token,
      title,
      body,
      data,
      sound: "default",
    }));

    const accessToken = (process.env.EXPO_ACCESS_TOKEN || "").trim();
    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(accessToken && { authorization: `Bearer ${accessToken}` }),
        },
        body: JSON.stringify(payloads),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        this.logger.warn(`Expo push failed (${response.status}): ${text.slice(0, 200)}`);
      }
    } catch (error) {
      this.logger.warn(
        `Expo push error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function isSummaryTask(content: string): boolean {
  return /\b(summari[sz]e|summary|saaransh|recap)\b/i.test(content);
}
