import { randomUUID } from "node:crypto";

import { BadRequestException, Inject, Injectable, Logger } from "@nestjs/common";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { Temporal } from "temporal-polyfill";

import { latestMessage, type LatestMessage, PAUSE_MS, stopReply } from "../chat/chat.store.ts";
import { transcriptOf } from "../calls/transcript.ts";
import { isOpen, progressOf, toReply, wordsOf } from "../chat/chat-message.ts";
import { deleteFiles } from "../files/attachment.store.ts";
import { PrismaService } from "../prisma.service.ts";
import type { Models } from "../prisma/contract.d.ts";
import { changeForUser } from "../prisma/user-lock.ts";
import { dayOf } from "../usage/limits.ts";
import {
  type AlwaysLoadedMemory,
  computeMemoryRankScore,
  MEMORY_LIMITS,
  type MemoryItem,
  type MemoryType,
  normalizeMemoryKey,
  PINNED_SEMANTIC_KEYS,
  type RememberInput,
  type ReminderAction,
  type ReminderInfo,
  type ReminderKind,
  type ReminderStatus,
  type ReminderTriggerType,
  type SearchMemoryResult,
} from "./memory.types.ts";
import { PineconeService } from "./pinecone.service.ts";
import { isRepeatRule, movedRule, nextOccurrence } from "./repeat-rule.ts";
import { hasOutsideWords } from "./outside-words.ts";
import { holdsSecret } from "./secrets.ts";
import { lockMemories } from "./user-clock.ts";

type MemoryRow = Models.public_Memory;
type ReminderRow = Models.public_Reminder;
type ChatSummaryRow = Models.public_ChatSummary;
type MessageRow = Models.public_ChatMessage;
export type ForgottenRow = Models.public_ForgottenMemory;
type Transaction = Parameters<Parameters<PrismaService["db"]["transaction"]>[0]>[0];

/** How long the job for something forgotten may take before it is tried again. It doubles each time. */
const FORGET_AGAIN_MS = 3 * 60_000;
const LONGEST_FORGET_AGAIN_MS = 6 * 60 * 60_000;
/** More than anyone sends before a reply is done. */
const MOST_EARLIER_MESSAGES = 20;
const SHORT_ANSWER = 30;
/** How many old rows are looked at together. */
const MOST_UNREAD = 500;
/** "In a minute" can be over by the time Dolphin has saved it. What is older than this was never meant to be due. */
const LATEST_DUE_MS = 5 * 60_000;
const HAS_PASSED = "That time has already passed. Look up what time it is now, and ask the user when they mean if it is not clear.";
const IS_DELETED = "The user has just deleted everything, so nothing is saved.";
const NO_RULE = "The repeatRule cannot be read, or it comes more often than once an hour, which is the most. Use an RFC 5545 RRULE, like FREQ=WEEKLY;BYDAY=MO.";
/** How many reminders are looked at together. */
const REMINDER_BATCH = 100;

/** Where a memory comes from, as far as it matters for what is there already. */
interface Origin {
  /** The reply that saves it, unless a job does. */
  replyId?: string;
  /** When the user said it. What they said later is newer, whichever is saved first. */
  saidAt?: Date;
  /** When the work on it began. If the user has deleted everything since then, it is not saved. */
  begunAt?: Date;
}

interface SavedMemory {
  memory: MemoryItem;
  /** What it takes the place of. */
  replaced?: { id: string; content: string } | null;
  /** Why it was not saved. The memory has no id then. */
  warning?: string;
}

export interface Exchange {
  /** Also those that got no answer, because the user went on writing. Or a call, which has both sides in it. */
  userMessages: MessageRow[];
  /** Null for a call. */
  assistantMessage: MessageRow | null;
  /** Of the answer, or of the call. */
  position: number;
  /** Whether what Dolphin said may be read too. Not when a stranger had a say in it, and the words of the user stand alone. */
  isAnswerRead: boolean;
}

export interface DueReminder {
  userId: string;
  memoryId: string;
  content: string;
  kind: ReminderKind;
  dueAt: Date;
}

/** The last one that was looked at. */
export type Place = Pick<DueReminder, "dueAt" | "memoryId">;

export interface EpisodeInput {
  title: string;
  summary: string;
  startedAt: string;
  endedAt: string;
  outcome?: string;
  importance?: number;
  extendEpisodeId?: string;
}

/** What someone said in a message of the chat, as the user reads it. Of files, only their names, and of a call its summary. */
export function saidIn(row: MessageRow): string {
  if (row.callSeconds !== null) return row.text || transcriptOf(progressOf(row).steps);
  return row.role === "assistant" ? toReply(row, progressOf(row)).text : wordsOf(row);
}

function toReminderInfo(row: ReminderRow): ReminderInfo {
  return {
    memoryId: row.memoryId,
    kind: row.kind,
    triggerType: row.triggerType,
    dueAt: row.dueAt ? row.dueAt.toISOString() : null,
    repeatRule: row.repeatRule,
    needsApproval: row.needsApproval,
    status: row.status,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
  };
}

function toMemoryItem(row: MemoryRow, reminder?: ReminderRow | null): MemoryItem {
  // Where it comes from is for us only.
  const { replyId: _, saidAt: __, ...data } = dataOf(row);
  return {
    id: row.id,
    type: row.type,
    content: row.content,
    data,
    importance: row.importance,
    pinned: row.pinned,
    status: row.status,
    replacesId: row.replacesId,
    sourceMessageIds: [...(row.sourceMessageIds ?? [])],
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(reminder !== undefined && { reminder: reminder ? toReminderInfo(reminder) : null }),
  };
}

function dataOf({ data }: Pick<MemoryRow, "data">): Record<string, unknown> {
  return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
}

function isUnexpired(row: Pick<MemoryRow, "expiresAt">, now: Date): boolean {
  return !row.expiresAt || row.expiresAt.getTime() > now.getTime();
}

/** What a memory is found by: an episode by its title too, and a reminder by the topic it waits for. */
function indexTextOf({ type, content, data }: Pick<MemoryRow, "type" | "content" | "data">): string {
  const { title, trigger } = (data ?? {}) as Record<string, unknown>;
  const about = type === "episodic" ? title : type === "prospective" ? trigger : undefined;
  return typeof about === "string" && about.trim() ? `${about.trim()}: ${content}` : content;
}

function isDateOnly(raw: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw.trim());
}

function parseOptionalDate(raw: string | undefined, options: { endOfDay?: boolean; timezone?: string } = {}): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Date-only string (YYYY-MM-DD): a day of the user. Treat `toDate` as its end so events on that date match.
  if (isDateOnly(trimmed)) {
    try {
      const day = Temporal.PlainDate.from(trimmed);
      const zone = sanitizeTimezone(options.timezone);
      const start = (options.endOfDay ? day.add({ days: 1 }) : day).toZonedDateTime(zone).epochMilliseconds;
      return new Date(options.endOfDay ? start - 1 : start);
    } catch {
      return null;
    }
  }

  // Without a zone it is what the clock of the user shows, however it is written. The server has another clock.
  const local = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2}(?::\d{2}(?:\.\d+)?)?)$/.exec(trimmed);
  if (local) {
    const [, day, hour = "", rest] = local;
    try {
      const time = Temporal.PlainDateTime.from(`${day}T${hour.padStart(2, "0")}:${rest}`);
      return withinReach(new Date(time.toZonedDateTime(sanitizeTimezone(options.timezone)).epochMilliseconds));
    } catch {
      return null;
    }
  }
  // Anything else that says no zone would be read by the clock of the server.
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed) ? withinReach(new Date(trimmed)) : null;
}

/** Null for a day that nobody means, such as one of the year 1000. */
function withinReach(time: Date): Date | null {
  const year = time.getUTCFullYear();
  return year >= 1800 && year <= 2200 ? time : null;
}

/** When it comes first. "Every day at 8", asked for at 9, begins tomorrow. Null when that has passed. */
function firstDue(dueAt: Date, repeatRule: string | null, timezone: string): Date | null {
  const now = new Date();
  if (now.getTime() - dueAt.getTime() <= LATEST_DUE_MS) return dueAt;
  return (repeatRule && nextOccurrence(repeatRule, dueAt, now, timezone)?.dueAt) || null;
}

function notSaved({ type, content }: RememberInput, warning: string): SavedMemory {
  const now = new Date().toISOString();
  const memory: MemoryItem = {
    id: "",
    type,
    content,
    data: {},
    importance: 3,
    pinned: false,
    status: "active",
    replacesId: null,
    sourceMessageIds: [],
    expiresAt: null,
    createdAt: now,
    updatedAt: now,
  };
  return { memory, warning };
}

/** Deleting waits for the same lock, so it is either over by now, or takes this away with the rest. */
async function isDeletedSince(tx: Transaction, userId: string, begunAt: Date | undefined): Promise<boolean> {
  const deletion = begunAt && (await tx.orm.public.AccountDeletion.first({ userId }));
  return Boolean(deletion && deletion.createdAt >= begunAt);
}

async function timezoneOf(tx: Pick<Transaction, "orm">, userId: string): Promise<string> {
  const profile = await tx.orm.public.UserProfile.first({ id: userId });
  return sanitizeTimezone(profile?.timezone);
}

/** These messages, and the question or the answer that belongs to each. Calls are neither. */
async function exchangesOf(tx: Transaction, userId: string, ids: string[]): Promise<string[]> {
  const messages = () => tx.orm.public.ChatMessage.where({ userId }).where((m) => m.callSeconds.isNull());
  const rows = ids.length > 0 ? await messages().where((m) => m.id.in(ids)).all() : [];
  const found = new Set(rows.map(({ id }) => id));
  for (const { role, position } of rows) {
    const other =
      role === "user"
        ? await messages().where((m) => m.position.gt(position)).orderBy((m) => m.position.asc()).first()
        : await messages().where((m) => m.position.lt(position)).orderBy((m) => m.position.desc()).first();
    if (other && other.role !== role) found.add(other.id);
  }
  return [...found];
}

/** A reply that is being written, or that the user may still come back to. */
async function openReply(tx: Pick<Transaction, "orm">, userId: string): Promise<LatestMessage | null> {
  const latest = await latestMessage(tx, userId);
  const isLeft = latest?.status === "paused" && Date.now() - latest.updatedAt.getTime() >= PAUSE_MS;
  return latest?.status === "working" || (latest?.status === "paused" && !isLeft) ? latest : null;
}

async function saveEpisode(
  tx: Transaction,
  userId: string,
  episode: EpisodeInput,
  sourceMessageIds: string[],
): Promise<MemoryItem> {
  const now = new Date().toISOString();
  const existing = episode.extendEpisodeId
    ? await tx.orm.public.Memory.first({ id: episode.extendEpisodeId, userId, type: "episodic", status: "active" })
    : null;
  const before = (existing?.data ?? {}) as Record<string, unknown>;
  const values = {
    content: episode.summary.trim(),
    data: {
      title: episode.title.trim(),
      startedAt: String(before.startedAt ?? (episode.startedAt || now)),
      endedAt: episode.endedAt || now,
      ...(episode.outcome?.trim() && { outcome: episode.outcome.trim() }),
    },
    importance: Math.max(existing?.importance ?? 1, episode.importance ?? 3),
    sourceMessageIds: [...new Set([...(existing?.sourceMessageIds ?? []), ...sourceMessageIds])],
    needsIndexing: true,
  };
  const updated = existing && (await tx.orm.public.Memory.where({ id: existing.id }).updateFirst(values));
  if (updated) return toMemoryItem(updated);
  return toMemoryItem(
    await tx.orm.public.Memory.create({ id: randomUUID(), userId, type: "episodic", pinned: false, status: "active", ...values }),
  );
}

interface Ranked {
  row: MemoryRow;
  similarity: number;
  score: number;
}

/** By how many words of the query a memory has. */
function rankByWords(rows: MemoryRow[], query: string, now: Date): Ranked[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{M}\p{N}_]/gu, ""))
    .filter((word) => word.length >= 2);
  return rows.flatMap((row) => {
    if (!isUnexpired(row, now)) return [];
    const { replyId: _, saidAt: __, ...data } = dataOf(row);
    const text = `${row.content} ${JSON.stringify(data)}`.toLowerCase();
    const similarity = words.length === 0 ? 0.5 : words.filter((word) => text.includes(word)).length / words.length;
    if (similarity === 0) return [];
    return [{ row, similarity, score: computeMemoryRankScore(similarity, row.importance, row.updatedAt, now) }];
  });
}

function topOf(ranked: Ranked[]): Ranked[] {
  return ranked.sort((a, b) => b.score - a.score).slice(0, MEMORY_LIMITS.searchResults);
}

/** Validates an IANA timezone string, falling back to Asia/Kolkata. */
function sanitizeTimezone(raw: string | undefined): string {
  if (!raw || typeof raw !== "string") return "Asia/Kolkata";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return "Asia/Kolkata";
  try {
    Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return trimmed;
  } catch {
    return "Asia/Kolkata";
  }
}

@Injectable()
export class MemoryStore {
  private readonly logger = new Logger(MemoryStore.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PineconeService) private readonly pinecone: PineconeService,
  ) {}

  /** Per-user transaction lock so memory updates for one user run strictly sequentially. */
  withUserLock<T>(userId: string, apply: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.prisma.db.transaction(async (tx) => {
      await lockMemories(tx, userId);
      return apply(tx);
    });
  }

  async getUserTimezone(userId: string): Promise<string> {
    return timezoneOf(this.prisma.db, userId);
  }

  async getSummary(userId: string): Promise<ChatSummaryRow | null> {
    return this.prisma.db.orm.public.ChatSummary.first({ userId });
  }

  /**
   * Loads everything that is ALWAYS included in the system prompt:
   * - Pinned active unexpired semantic memories (up to 20)
   * - All active procedural rules (up to 30)
   * - Prospective reminders/tasks due in the next 24h (plus overdue ones)
   * - Reminders that wait for a topic (up to 20), because the model does not search for each topic
   */
  async loadAlwaysLoaded(userId: string, now = new Date()): Promise<AlwaysLoadedMemory> {
    const windowEnd = new Date(now.getTime() + MEMORY_LIMITS.prospectiveWindowHours * 3_600_000);

    const [profile, semanticRows, proceduralRows, timedReminders, topicReminders] = await Promise.all([
      this.prisma.db.orm.public.UserProfile.first({ id: userId }),
      this.prisma.db.orm.public.Memory.where({ userId, type: "semantic", status: "active", pinned: true })
        .orderBy((m) => m.importance.desc())
        .limit(MEMORY_LIMITS.loadedRows)
        .all(),
      this.prisma.db.orm.public.Memory.where({ userId, type: "procedural", status: "active" })
        .orderBy((m) => m.createdAt.asc())
        .limit(MEMORY_LIMITS.loadedRows)
        .all(),
      this.prisma.db.orm.public.Reminder.where({ userId, triggerType: "time", status: "pending" })
        .where((r) => r.dueAt.lte(windowEnd))
        .orderBy((r) => r.dueAt.asc())
        .limit(20)
        .all(),
      this.prisma.db.orm.public.Reminder.where({ userId, triggerType: "topic", status: "pending" })
        .orderBy((r) => r.createdAt.desc())
        .limit(MEMORY_LIMITS.topicReminders)
        .all(),
    ]);

    const reminderMemoryIds = [...timedReminders, ...topicReminders].map((r) => r.memoryId);
    const reminderMemoryRows =
      reminderMemoryIds.length > 0
        ? await this.prisma.db.orm.public.Memory.where({ userId, status: "active" })
            .where((m) => m.id.in(reminderMemoryIds))
            .all()
        : [];
    const memoryById = new Map(reminderMemoryRows.map((m) => [m.id, m]));

    const withMemory = (reminders: ReminderRow[]) =>
      reminders.flatMap((reminder) => {
        const mem = memoryById.get(reminder.memoryId);
        return mem && isUnexpired(mem, now) ? [toMemoryItem(mem, reminder)] : [];
      });

    return {
      timezone: sanitizeTimezone(profile?.timezone),
      pinnedSemantic: semanticRows
        .filter((row) => isUnexpired(row, now))
        .slice(0, MEMORY_LIMITS.pinnedSemantic)
        .map((r) => toMemoryItem(r)),
      procedural: proceduralRows
        .filter((row) => isUnexpired(row, now))
        .slice(0, MEMORY_LIMITS.procedural)
        .map((r) => toMemoryItem(r)),
      upcomingReminders: withMemory(timedReminders),
      topicReminders: withMemory(topicReminders),
    };
  }

  /**
   * A page of the active memories for the Memory screen, the newest first, and how many there are. Reminders that are over
   * are only in the list of reminders. `before` is the last one of the page before.
   */
  async listPage(
    userId: string,
    { type, before, limit }: { type?: MemoryType; before?: { updatedAt: Date; id: string }; limit: number },
    now = new Date(),
  ): Promise<{ memories: MemoryItem[]; total: number; hasMore: boolean }> {
    const { orm } = this.prisma.db;
    const open = type === undefined ? await orm.public.Reminder.where({ userId, status: "pending" }).select("memoryId").all() : [];
    const openIds = open.map(({ memoryId }) => memoryId);
    const all = orm.public.Memory.where({ userId, status: "active" })
      .where((m) => (type ? m.type.eq(type) : or(m.type.neq("prospective"), m.id.in(openIds))))
      .where((m) => or(m.expiresAt.isNull(), m.expiresAt.gt(now)));
    const { total } = await all.aggregate((rows) => ({ total: rows.count() }));
    const rows = await all
      .with((memories) => before !== undefined && memories.where((m) => or(m.updatedAt.lt(before.updatedAt), and(m.updatedAt.eq(before.updatedAt), m.id.lt(before.id)))))
      .orderBy([(m) => m.updatedAt.desc(), (m) => m.id.desc()])
      .limit(limit + 1)
      .all();
    const page = rows.slice(0, limit);
    const ids = page.filter((row) => row.type === "prospective").map(({ id }) => id);
    const reminders = ids.length > 0 ? await orm.public.Reminder.where({ userId }).where((r) => r.memoryId.in(ids)).all() : [];
    const reminderOf = new Map(reminders.map((reminder) => [reminder.memoryId, reminder]));
    return {
      memories: page.map((row) => toMemoryItem(row, row.type === "prospective" ? (reminderOf.get(row.id) ?? null) : undefined)),
      total,
      hasMore: rows.length > limit,
    };
  }

  async listActive(userId: string, type?: MemoryType, now = new Date()): Promise<MemoryItem[]> {
    return (await this.listPage(userId, { type, limit: MEMORY_LIMITS.loadedRows }, now)).memories;
  }

  /** Lists reminders & tasks for the user (for Tasks screen / tool inspection). */
  async listReminders(userId: string): Promise<MemoryItem[]> {
    const newest = (statuses: ReminderStatus[], limit: number) =>
      this.prisma.db.orm.public.Reminder.where({ userId })
        .where((r) => r.status.in(statuses))
        .orderBy((r) => r.updatedAt.desc())
        .limit(limit)
        .all();
    // First what is still to come, which many that are over would otherwise keep off the list.
    const [open, over] = await Promise.all([
      newest(["pending", "waiting_approval"], MEMORY_LIMITS.loadedRows),
      newest(["done", "cancelled"], 100),
    ]);
    return this.withMemories(userId, [...open, ...over]);
  }

  /** What the user was told in the chat since then because its time had come. */
  async remindedSince(userId: string, since: Date): Promise<MemoryItem[]> {
    const reminders = await this.prisma.db.orm.public.Reminder.where({ userId })
      .where((r) => r.lastRunAt.gt(since))
      .orderBy((r) => r.lastRunAt.asc())
      .all();
    return this.withMemories(userId, reminders);
  }

  private async withMemories(userId: string, reminders: ReminderRow[]): Promise<MemoryItem[]> {
    if (reminders.length === 0) return [];
    const ids = reminders.map((r) => r.memoryId);
    const memories = await this.prisma.db.orm.public.Memory.where({ userId })
      .where((m) => m.id.in(ids))
      .all();
    const memoryById = new Map(memories.map((m) => [m.id, m]));
    return reminders.flatMap((reminder) => {
      const mem = memoryById.get(reminder.memoryId);
      return mem ? [toMemoryItem(mem, reminder)] : [];
    });
  }

  /** Returns active semantic memories (with keys) and active procedural rules for background extraction. */
  async listForExtraction(userId: string, now = new Date()): Promise<{
    semantic: MemoryItem[];
    procedural: MemoryItem[];
  }> {
    const [semanticRows, proceduralRows] = await Promise.all([
      this.prisma.db.orm.public.Memory.where({ userId, type: "semantic", status: "active" })
        .orderBy((m) => m.updatedAt.desc())
        .limit(100)
        .all(),
      this.prisma.db.orm.public.Memory.where({ userId, type: "procedural", status: "active" })
        .orderBy((m) => m.createdAt.asc())
        .limit(MEMORY_LIMITS.loadedRows)
        .all(),
    ]);
    return {
      semantic: semanticRows.filter((r) => isUnexpired(r, now)).map((r) => toMemoryItem(r)),
      procedural: proceduralRows.filter((r) => isUnexpired(r, now)).map((r) => toMemoryItem(r)),
    };
  }

  /** Saves a memory created by the `remember` tool or background extraction job. */
  async saveMemory(
    userId: string,
    input: RememberInput,
    sourceMessageIds: string[] = [],
    origin: Origin = {},
  ): Promise<SavedMemory> {
    const now = new Date();
    // The label too, because the text may leave out what the number is.
    if (holdsSecret(`${input.key?.replaceAll("_", " ") ?? ""} ${input.content} ${input.value ?? ""} ${input.trigger ?? ""}`)) {
      return notSaved(input, "Passwords, PINs, codes, and the numbers of cards, Aadhaar and PAN are never saved. Tell the user so.");
    }
    const timezone = await this.getUserTimezone(userId);
    const expiresAt = parseOptionalDate(input.expiresAt, { timezone, endOfDay: true });
    const importance = input.importance ?? (input.type === "procedural" ? 4 : 3);

    if (input.type === "prospective") {
      return this.saveReminderMemory(userId, input, sourceMessageIds, { ...origin, importance, expiresAt, timezone });
    }

    if (input.type === "procedural") {
      const result = await this.withUserLock(userId, async (tx) => {
        if (await isDeletedSince(tx, userId, origin.begunAt)) return notSaved(input, IS_DELETED);
        const rules = await tx.orm.public.Memory.where({
          userId,
          type: "procedural",
          status: "active",
        }).all();
        const existing = rules.filter((row) => isUnexpired(row, now));
        const normalizedContent = input.content.trim().toLowerCase();
        const duplicate = existing.find((m) => m.content.trim().toLowerCase() === normalizedContent);
        if (duplicate) return { memory: toMemoryItem(duplicate) };
        if (existing.length >= MEMORY_LIMITS.procedural) {
          const list = existing.map(({ id, content }) => `[${id}] ${content}`).join("\n");
          return notSaved(
            input,
            `There are already ${MEMORY_LIMITS.procedural} rules, which is the most. Ask the user which one to remove, forget it, and then save this one:\n${list}`,
          );
        }

        const id = randomUUID();
        const data = { trigger: input.trigger?.trim() || "always" };
        const created = await tx.orm.public.Memory.create({
          id,
          userId,
          type: "procedural",
          content: input.content.trim(),
          data,
          importance,
          pinned: true,
          status: "active",
          sourceMessageIds,
          expiresAt,
          needsIndexing: false,
        });
        return { memory: toMemoryItem(created) };
      });
      return result;
    }

    // Semantic memory: replace existing active memory with the same normalized key (cross-language safe!).
    const key = input.key ? normalizeMemoryKey(input.key) : undefined;
    const category = input.category ?? "fact";
    const value = input.value ?? input.content;
    const autoPinned = key ? PINNED_SEMANTIC_KEYS.has(key) : false;

    const result = await this.withUserLock(userId, async (tx) => {
      if (await isDeletedSince(tx, userId, origin.begunAt)) return { ...notSaved(input, IS_DELETED), isNew: false };
      let replaced: SavedMemory["replaced"] = null;
      let existingPinned = false;

      const candidates = await tx.orm.public.Memory.where({
        userId,
        type: "semantic",
        status: "active",
      }).all();
      const isSame = (row: MemoryRow) =>
        isUnexpired(row, now) && row.content.trim().toLowerCase() === input.content.trim().toLowerCase();
      // Idempotency: if identical content already exists, skip duplicate insert and vector upsert.
      const same = key ? undefined : candidates.find(isSame);
      if (same) return { memory: toMemoryItem(same), replaced: null, isNew: false };

      if (key) {
        const match = candidates.find((row) => {
          const data = row.data as Record<string, unknown> | null;
          return typeof data?.key === "string" && normalizeMemoryKey(data.key) === key;
        });
        if (match) {
          if (isSame(match)) return { memory: toMemoryItem(match), replaced: null, isNew: false };
          // A job can come after one for a later message, or after Dolphin has saved the same message itself.
          const known = dataOf(match).saidAt;
          const knownAt = typeof known === "string" ? new Date(known) : match.createdAt;
          const isOlder = origin.saidAt && (origin.replyId ? knownAt > origin.saidAt : knownAt >= origin.saidAt);
          if (isOlder) return { memory: toMemoryItem(match), replaced: null, isNew: false };
          replaced = { id: match.id, content: match.content };
          existingPinned = match.pinned;
          // Pinecone has it, until `indexMissing` takes it out.
          await tx.orm.public.Memory.where({ id: match.id })
            .updateAndCount({ status: "replaced", needsIndexing: true });
        }
      }

      if (!replaced && candidates.filter((row) => isUnexpired(row, now)).length >= MEMORY_LIMITS.facts) {
        const warning = `There are already ${MEMORY_LIMITS.facts} facts, which is the most. Ask the user what can go, forget it, and then save this.`;
        return { ...notSaved(input, warning), isNew: false };
      }

      const pinnedCount =
        input.pinned || autoPinned || existingPinned
          ? (
              await tx.orm.public.Memory.where({
                userId,
                type: "semantic",
                status: "active",
                pinned: true,
              }).all()
            ).filter((r) => isUnexpired(r, now)).length
          : 0;
      const shouldPin =
        (input.pinned ?? (autoPinned || existingPinned)) &&
        pinnedCount < MEMORY_LIMITS.pinnedSemantic;

      const data = {
        category,
        ...(key && { key }),
        value,
        ...(origin.saidAt && { saidAt: origin.saidAt.toISOString() }),
      };
      const id = randomUUID();
      const created = await tx.orm.public.Memory.create({
        id,
        userId,
        type: "semantic",
        content: input.content.trim(),
        data,
        importance: shouldPin ? Math.max(importance, 4) : importance,
        pinned: shouldPin,
        status: "active",
        replacesId: replaced?.id ?? null,
        sourceMessageIds,
        expiresAt,
      });
      return { memory: toMemoryItem(created), replaced, isNew: true };
    });

    const { isNew, ...saved } = result;
    if (isNew) await this.index(userId, saved.memory.id);
    return saved;
  }

  /** Replaces an existing procedural rule by ID with a new conflicting rule. */
  async replaceProcedural(
    userId: string,
    oldId: string,
    content: string,
    trigger: string,
    sourceMessageIds: string[] = [],
    { begunAt }: Origin = {},
  ): Promise<MemoryItem | null> {
    return this.withUserLock(userId, async (tx) => {
      if (await isDeletedSince(tx, userId, begunAt)) return null;
      const old = await tx.orm.public.Memory.first({
        id: oldId,
        userId,
        type: "procedural",
        status: "active",
      });
      if (!old) return null;
      await tx.orm.public.Memory.where({ id: oldId }).updateAndCount({ status: "replaced" });
      const created = await tx.orm.public.Memory.create({
        id: randomUUID(),
        userId,
        type: "procedural",
        content: content.trim(),
        data: { trigger: trigger || "always" },
        importance: old.importance,
        pinned: true,
        status: "active",
        replacesId: oldId,
        sourceMessageIds,
        needsIndexing: false,
      });
      return toMemoryItem(created);
    });
  }

  /**
   * Saves or extends the episodes that were found in some messages, and how far the chat has been read.
   * Both or nothing, so a job that is tried again does not save them twice.
   */
  async saveEpisodes(
    userId: string,
    episodes: EpisodeInput[],
    { sourceMessageIds, upTo }: { sourceMessageIds: string[]; upTo?: number },
  ): Promise<MemoryItem[]> {
    const saved = await this.withUserLock(userId, async (tx) => {
      const current = await tx.orm.public.EpisodeProgress.first({ userId });
      if (upTo !== undefined && current && current.upTo >= upTo) return [];
      // The user may have deleted everything while the model read it.
      const read = await tx.orm.public.ChatMessage.where({ userId }).where((m) => m.id.in(sourceMessageIds)).select("id").all();
      if (read.length < sourceMessageIds.length) return [];
      const items: MemoryItem[] = [];
      for (const episode of episodes) items.push(await saveEpisode(tx, userId, episode, sourceMessageIds));
      if (upTo !== undefined) {
        await tx.orm.public.EpisodeProgress.upsert({ create: { userId, upTo }, update: { upTo } });
      }
      return items;
    });
    for (const { id } of saved) await this.index(userId, id);
    return saved;
  }

  private async saveReminderMemory(
    userId: string,
    input: RememberInput,
    sourceMessageIds: string[],
    { importance, expiresAt, timezone, replyId, begunAt }: Origin & { importance: number; expiresAt: Date | null; timezone: string },
  ): Promise<SavedMemory> {
    const kind: ReminderKind = input.kind ?? "remind";
    const triggerType: ReminderTriggerType = input.triggerType ?? (input.dueAt ? "time" : "topic");
    const isTimed = triggerType === "time";
    // A day alone says nothing about when to remind.
    const askedFor = isTimed && input.dueAt && !isDateOnly(input.dueAt) ? parseOptionalDate(input.dueAt, { timezone }) : null;
    const topic = isTimed ? undefined : input.trigger?.trim();
    const repeatRule = (isTimed && input.repeatRule?.trim()) || null;

    if (isTimed && !askedFor) {
      return notSaved(input, "Missing or invalid dueAt timestamp. Ask the user for the exact date and time before saving.");
    }
    // Without its topic a reminder could never come up, and the text often leaves it out.
    if (!isTimed && !topic) {
      return notSaved(input, "Missing trigger. Call this again with the topic that has to come up as the trigger. Ask the user if you do not know it.");
    }
    if (repeatRule && !isRepeatRule(repeatRule)) {
      return notSaved(input, NO_RULE);
    }

    const dueAt = askedFor && firstDue(askedFor, repeatRule, timezone);
    if (askedFor && !dueAt) return notSaved(input, HAS_PASSED);

    const content = input.content.trim();
    const schedule = {
      kind,
      triggerType,
      dueAt,
      repeatRule,
      status: "pending" as const,
      lastRunAt: null,
    };
    const values = {
      content,
      data: { ...(topic && { trigger: topic }), ...(replyId && { replyId }) },
      importance: Math.max(importance, 4),
      sourceMessageIds,
      // One that comes once is over by itself, and would be lost if it expired at the time it is due.
      expiresAt: isTimed && !repeatRule ? null : expiresAt,
      needsIndexing: !isTimed,
    };

    const saved = await this.withUserLock(userId, async (tx) => {
      if (await isDeletedSince(tx, userId, begunAt)) return { warning: IS_DELETED };
      const allOpen = await tx.orm.public.Reminder.where({ userId, status: "pending" }).all();
      const open = allOpen.filter((reminder) => reminder.triggerType === triggerType);
      const rows = await tx.orm.public.Memory.where({ userId, status: "active" })
        .where((m) => m.id.in(open.map(({ memoryId }) => memoryId)))
        .all();
      const same = rows.find((row) => {
        const old = open.find(({ memoryId }) => memoryId === row.id);
        return (
          row.content.toLowerCase() === content.toLowerCase() &&
          old?.dueAt?.getTime() === dueAt?.getTime() &&
          old?.repeatRule === repeatRule &&
          dataOf(row).trigger === topic
        );
      });
      if (same) {
        // It is of this reply now, or the next reminder would be taken for another wording of it.
        const updated = await tx.orm.public.Memory.where({ id: same.id }).updateFirst({ data: values.data });
        return { memory: updated ?? same, reminder: open.find(({ memoryId }) => memoryId === same.id)! };
      }

      // Another answer to the same message says it again, in other words. The first one no longer counts.
      const [askedId] = sourceMessageIds;
      const earlier = rows.find(
        (row) => askedId && replyId && row.sourceMessageIds.includes(askedId) && ![undefined, replyId].includes(dataOf(row).replyId as string | undefined),
      );
      if (earlier) {
        const updated = await tx.orm.public.Memory.where({ id: earlier.id }).updateFirst(values);
        const moved = await tx.orm.public.Reminder.where({ memoryId: earlier.id }).updateFirst(schedule);
        if (updated && moved) return { memory: updated, reminder: moved };
      }
      if (allOpen.length >= MEMORY_LIMITS.openReminders) {
        return { warning: `There are already ${MEMORY_LIMITS.openReminders} open reminders, which is the most. Ask the user which ones can go, cancel them, and then save this one.` };
      }

      const id = randomUUID();
      const createdMemory = await tx.orm.public.Memory.create({ id, userId, type: "prospective", pinned: false, status: "active", ...values });
      const createdReminder = await tx.orm.public.Reminder.create({ memoryId: id, userId, ...schedule });
      return { memory: createdMemory, reminder: createdReminder };
    });

    if (saved.warning !== undefined) return notSaved(input, saved.warning);
    const { memory, reminder } = saved;
    if (memory.needsIndexing) await this.index(userId, memory.id);
    return { memory: toMemoryItem(memory, reminder) };
  }

  /**
   * Searches active, unexpired memories for a user (spec Section 6):
   * - Vector search via Pinecone when configured (70% similarity, 20% importance, 10% recency)
   * - Date range filter on episodic memories (for questions like "last week")
   * - By words in Postgres for what Pinecone does not have: rules, timed reminders and what it still has to get.
   *   For everything if it is not configured or fails
   * - Max 10 results
   *
   * It gives topic reminders too, however far off they are, so finding one says nothing. It is done once
   * Dolphin has told the user, and says so with `update_reminder`.
   */
  async searchMemories(
    userId: string,
    options: {
      query: string;
      type?: MemoryType;
      fromDate?: string;
      toDate?: string;
      now?: Date;
    },
  ): Promise<SearchMemoryResult[]> {
    const now = options.now ?? new Date();
    const byDate = options.fromDate || options.toDate;
    const timezone = byDate ? await this.getUserTimezone(userId) : undefined;
    const fromDate = parseOptionalDate(options.fromDate, { timezone });
    const toDate = parseOptionalDate(options.toDate, { timezone, endOfDay: true });

    // Those that are over are never found, however many there are.
    const open = await this.prisma.db.orm.public.Reminder.where({ userId, status: "pending" }).all();
    const dueAtOf = new Map(open.map(({ memoryId, dueAt }) => [memoryId, dueAt]));
    const isFindable = (row: MemoryRow) =>
      isUnexpired(row, now) && (!options.type || row.type === options.type) && (row.type !== "prospective" || dueAtOf.has(row.id));
    const memories = () => this.prisma.db.orm.public.Memory.where({ userId, status: "active" });
    const newest = async (limit: number, isMissingOnly = false) => {
      const others = memories().where((m) => m.type.neq("prospective"));
      const [rows, reminders] = await Promise.all([
        (isMissingOnly ? others.where((m) => or(m.needsIndexing.eq(true), m.type.eq("procedural"))) : others)
          .where((m) => (options.type ? m.type.eq(options.type) : m.type.neq("prospective")))
          .orderBy((m) => m.updatedAt.desc())
          .limit(limit)
          .all(),
        memories().where((m) => m.id.in([...dueAtOf.keys()])).all(),
      ]);
      return [...rows, ...reminders].filter(isFindable);
    };

    // Date-range lookup (e.g. "what happened last week?")
    if (fromDate || toDate) {
      const matching = (await newest(MEMORY_LIMITS.searchedByDate)).filter((row) => {
        const data = dataOf(row);
        const timeOf = (value: unknown) => (typeof value === "string" && row.type === "episodic" ? parseOptionalDate(value, { timezone }) : null);
        const start = timeOf(data.startedAt) ?? dueAtOf.get(row.id) ?? row.createdAt;
        const end = timeOf(data.endedAt) ?? start;
        return (!fromDate || end >= fromDate) && (!toDate || start <= toDate);
      });
      return this.hydrateSearchResults(
        userId,
        topOf(matching.map((row) => ({ row, similarity: 0.75, score: computeMemoryRankScore(0.75, row.importance, row.updatedAt, now) }))),
      );
    }

    // Vector search via Pinecone
    const hits = await this.pinecone.searchMemories(userId, options.query, {
      type: options.type,
      topK: 30,
    });

    if (hits && hits.length > 0) {
      const rows = await memories().where((m) => m.id.in(hits.map(({ id }) => id))).all();
      const rowMap = new Map(rows.filter(isFindable).map((r) => [r.id, r]));
      const byMeaning = hits.flatMap((hit) => {
        const row = rowMap.get(hit.id);
        if (!row) return [];
        const score = computeMemoryRankScore(hit.score, row.importance, row.updatedAt, now);
        return score < MEMORY_LIMITS.minSearchScore ? [] : [{ row, similarity: hit.score, score }];
      });
      const others = (await newest(100, true)).filter(({ id }) => !rowMap.has(id));
      const byWords = rankByWords(others, options.query, now).filter(({ similarity }) => similarity >= MEMORY_LIMITS.minWordShare);
      return this.hydrateSearchResults(userId, topOf([...byMeaning, ...byWords]));
    }

    // Fallback: Postgres substring/word match when Pinecone is unconfigured or unavailable.
    return this.hydrateSearchResults(userId, topOf(rankByWords(await newest(100), options.query, now)));
  }

  private async hydrateSearchResults(
    userId: string,
    ranked: Array<{ row: MemoryRow; similarity: number; score: number }>,
  ): Promise<SearchMemoryResult[]> {
    const prospectiveIds = ranked.filter(({ row }) => row.type === "prospective").map(({ row }) => row.id);
    const reminders =
      prospectiveIds.length > 0
        ? await this.prisma.db.orm.public.Reminder.where({ userId })
            .where((r) => r.memoryId.in(prospectiveIds))
            .all()
        : [];
    const reminderMap = new Map(reminders.map((r) => [r.memoryId, r]));

    const results: SearchMemoryResult[] = [];

    for (const { row, similarity, score } of ranked) {
      const reminder = row.type === "prospective" ? reminderMap.get(row.id) : undefined;
      // Skip already completed/cancelled reminders in active search.
      if (reminder && (reminder.status === "done" || reminder.status === "cancelled")) continue;
      results.push({
        id: row.id,
        type: row.type,
        content: row.content,
        data: (row.data && typeof row.data === "object" && !Array.isArray(row.data)
          ? (row.data as Record<string, unknown>)
          : {}),
        importance: row.importance,
        score: Number(score.toFixed(3)),
        similarity: Number(similarity.toFixed(3)),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        ...(reminder && { reminder: toReminderInfo(reminder) }),
      });
    }

    return results;
  }

  /**
   * Permanently deletes memories and their older `replaces_id` version chains from Postgres, and marks
   * their `source_message_ids` as `hidden_from_ai = true`. What else says them (Pinecone, answers in the chat,
   * its summary, calls, episodes) is taken out by a job. `ForgottenMemory` keeps that job until it is done, so it
   * survives a crash. An episode comes from many messages about other things too, so the job finds its own.
   */
  async forgetMemories(
    userId: string,
    rootIds: string[],
    replyId: string | null = null,
  ): Promise<{ deletedIds: string[]; hiddenMessageIds: string[] }> {
    if (rootIds.length === 0) return { deletedIds: [], hiddenMessageIds: [] };

    return this.withUserLock(userId, async (tx) => {
      const allUserMemories = await tx.orm.public.Memory.where({ userId }).all();
      const byId = new Map(allUserMemories.map((m) => [m.id, m]));

      const toDelete = new Set<string>();
      const queue = [...rootIds];
      while (queue.length > 0) {
        const currentId = queue.pop()!;
        if (toDelete.has(currentId)) continue;
        const row = byId.get(currentId);
        if (!row) continue;
        toDelete.add(currentId);
        if (row.replacesId && !toDelete.has(row.replacesId)) {
          queue.push(row.replacesId);
        }
      }

      const deletedIds = [...toDelete];
      if (deletedIds.length === 0) {
        return { deletedIds: [], hiddenMessageIds: [] };
      }

      const sourceMsgSet = new Set<string>();
      for (const id of deletedIds) {
        const row = byId.get(id)!;
        if (row.type !== "episodic") for (const messageId of row.sourceMessageIds) sourceMsgSet.add(messageId);
        const { title } = (row.data ?? {}) as Record<string, unknown>;
        const content = typeof title === "string" ? `${title}: ${row.content}` : row.content;
        await tx.orm.public.ForgottenMemory.create({ id, userId, content, replyId });
      }

      await tx.orm.public.Reminder.where({ userId })
        .where((r) => r.memoryId.in(deletedIds))
        .deleteAll();
      await tx.orm.public.Memory.where({ userId })
        .where((m) => m.id.in(deletedIds))
        .deleteAll();

      const hiddenMessageIds = await exchangesOf(tx, userId, [...sourceMsgSet]);
      if (hiddenMessageIds.length > 0) {
        await tx.orm.public.ChatMessage.where({ userId })
          .where((m) => m.id.in(hiddenMessageIds))
          .updateAll({ hiddenFromAi: true });
      }

      return { deletedIds, hiddenMessageIds };
    });
  }

  async hasForgotten(userId: string): Promise<boolean> {
    return (await this.prisma.db.orm.public.ForgottenMemory.first({ userId })) !== null;
  }

  /** What is left to do for users who had something forgotten. */
  async usersWithForgotten(now = new Date()): Promise<string[]> {
    const rows = await this.prisma.db.orm.public.ForgottenMemory.where((f) => f.tryAt.lte(now))
      .orderBy((f) => f.tryAt.asc())
      .limit(20)
      .all();
    return [...new Set(rows.map(({ userId }) => userId))];
  }

  /**
   * Takes what one user had forgotten, for a while: another server, or this one after a crash, takes it again
   * later, and waits longer each time. It waits for the reply or the call that was asked to forget, which still
   * says it.
   */
  async takeForgotten(userId: string, now = new Date()): Promise<ForgottenRow[]> {
    return this.withUserLock(userId, async (tx) => {
      const rows = await tx.orm.public.ForgottenMemory.where({ userId }).where((f) => f.tryAt.lte(now)).all();
      const replyIds = rows.flatMap(({ replyId }) => (replyId ? [replyId] : []));
      const asked = await tx.orm.public.ChatMessage.where({ userId }).where((m) => m.id.in(replyIds)).all();
      const openIds = new Set<string | null>(asked.filter(isOpen).map(({ id }) => id));
      const ready = rows.filter(({ replyId }) => !openIds.has(replyId));
      for (const { id, tries } of ready) {
        const tryAt = new Date(now.getTime() + Math.min(FORGET_AGAIN_MS * 2 ** tries, LONGEST_FORGET_AGAIN_MS));
        await tx.orm.public.ForgottenMemory.where({ id }).updateAndCount({ tries: tries + 1, tryAt });
      }
      return ready;
    });
  }

  /** Nothing went wrong, so the next time does not have to wait longer. */
  async forgetAgainSoon(userId: string, ids: string[]): Promise<void> {
    await this.prisma.db.orm.public.ForgottenMemory.where({ userId })
      .where((f) => f.id.in(ids))
      .updateAll({ tryAt: new Date(), tries: 0 });
  }

  async deleteForgotten(userId: string, ids: string[]): Promise<void> {
    await this.prisma.db.orm.public.ForgottenMemory.where({ userId }).where((f) => f.id.in(ids)).deleteAll();
  }

  /** The messages that the model may still read as they are: in the chat, or for episodes. */
  async readableMessages(userId: string): Promise<MessageRow[]> {
    const [summary, progress] = await Promise.all([
      this.getSummary(userId),
      this.prisma.db.orm.public.EpisodeProgress.first({ userId }),
    ]);
    return this.prisma.db.orm.public.ChatMessage.where({ userId, hiddenFromAi: false })
      .where((m) => m.position.gt(Math.min(summary?.upTo ?? 0, progress?.upTo ?? 0)))
      .orderBy((m) => m.position.asc())
      .all();
  }

  /** Changes what a reply or a call looked up or saved. Not in one that is still open, which would undo it. */
  async saveSteps(userId: string, id: string, steps: MessageRow["steps"]): Promise<void> {
    await this.prisma.db.orm.public.ChatMessage.where({ id, userId })
      .where((m) => or(m.status.isNull(), m.status.neq("working")))
      .where((m) => or(m.callSeconds.isNull(), m.leaseExpiresAt.isNull()))
      .updateAndCount({ steps });
  }

  /** Changes what is known of a call that is over, and lets go of what was said in it word for word. */
  async rewriteCall(userId: string, id: string, text: string): Promise<void> {
    await this.prisma.db.orm.public.ChatMessage.where({ id, userId }).updateAndCount({ text, steps: [] });
  }

  /** With the question or the answer that belongs to each, because one alone would be asked or done again. */
  async hideExchanges(userId: string, rows: MessageRow[], ids: Set<string>): Promise<void> {
    const hidden = rows.flatMap((row, index) => {
      const [before, after] = [rows[index - 1], rows[index + 1]];
      const isHidden =
        ids.has(row.id) ||
        (row.role === "user" && row.callSeconds === null && after?.role === "assistant" && ids.has(after.id)) ||
        (row.role === "assistant" && before?.role === "user" && ids.has(before.id));
      return isHidden ? [row.id] : [];
    });
    if (hidden.length === 0) return;
    await this.prisma.db.orm.public.ChatMessage.where({ userId })
      .where((m) => m.id.in(hidden))
      .updateAll({ hiddenFromAi: true });
  }

  removeFromIndex(userId: string, ids: string[]): Promise<boolean> {
    return this.pinecone.deleteMemories(userId, ids);
  }

  /** Updates a reminder/task status or schedule. */
  async updateReminder(
    userId: string,
    memoryId: string,
    action: ReminderAction,
    options: { dueAt?: string; repeatRule?: string } = {},
  ): Promise<MemoryItem | null> {
    return this.withUserLock(userId, async (tx) => {
      const reminder = await tx.orm.public.Reminder.first({ memoryId, userId });
      if (!reminder) return null;

      let patch: Partial<{
        status: ReminderStatus;
        dueAt: Date | null;
        repeatRule: string | null;
        needsApproval: boolean;
        triggerType: ReminderTriggerType;
        lastRunAt: Date | null;
      }> = {};

      switch (action) {
        case "complete":
          // One time of it is done, and the next one still comes. `cancel` ends it.
          if (reminder.repeatRule) break;
          patch = { status: "done" };
          break;
        case "cancel":
          patch = { status: "cancelled" };
          break;
        case "approve":
          // An older app still offers it, for a task from before it was a question in the chat.
          if (reminder.status === "waiting_approval") patch = { status: "pending", needsApproval: false };
          break;
        case "skip": {
          // On a screen that is out of date it may still look open.
          if (reminder.status !== "pending") break;
          const now = new Date();
          const from = reminder.dueAt && reminder.dueAt > now ? reminder.dueAt : now;
          const next =
            reminder.repeatRule && reminder.dueAt
              ? nextOccurrence(reminder.repeatRule, reminder.dueAt, from, await timezoneOf(tx, userId))
              : null;
          patch = next ? { ...next, lastRunAt: null } : { status: "cancelled" };
          break;
        }
        case "reschedule": {
          const timezone = await timezoneOf(tx, userId);
          const askedFor = options.dueAt && !isDateOnly(options.dueAt) ? parseOptionalDate(options.dueAt, { timezone }) : null;
          if (!askedFor) {
            throw new BadRequestException("Invalid dueAt timestamp for reschedule. Ask the user for the exact date and time.");
          }
          if (options.repeatRule && !isRepeatRule(options.repeatRule)) {
            throw new BadRequestException(NO_RULE);
          }
          const repeatRule = options.repeatRule ?? (reminder.repeatRule && movedRule(reminder.repeatRule, reminder.dueAt, askedFor, timezone));
          const nextDue = firstDue(askedFor, repeatRule, timezone);
          if (!nextDue) throw new BadRequestException(HAS_PASSED);
          // It would be cancelled instead of coming then.
          await tx.orm.public.Memory.where({ id: memoryId, userId })
            .where((m) => m.expiresAt.lte(nextDue))
            .updateAndCount({ expiresAt: null });
          patch = {
            status: "pending",
            // Also one that waited for a topic, which has a time now.
            triggerType: "time",
            lastRunAt: null,
            dueAt: nextDue,
            repeatRule: repeatRule || null,
          };
          break;
        }
      }

      const updated =
        Object.keys(patch).length > 0
          ? await tx.orm.public.Reminder.where({ memoryId, userId }).updateFirst(patch)
          : reminder;
      // Pinecone has only those that still wait for their topic.
      if (reminder.triggerType === "topic") {
        await tx.orm.public.Memory.where({ id: memoryId, userId }).updateAndCount({ needsIndexing: true });
      }
      const mem = await tx.orm.public.Memory.first({ id: memoryId, userId });
      if (!updated || !mem) return null;
      return toMemoryItem(mem, updated);
    });
  }

  /**
   * Some of those whose time has come, the oldest first, and where to go on from. One that cannot be posted now stays
   * due, so whoever goes through them has to go past it.
   */
  async dueReminders(now = new Date(), after: Place | null = null): Promise<{ due: DueReminder[]; last: Place | null }> {
    const rows = await this.prisma.db.orm.public.Reminder.where({ triggerType: "time", status: "pending" })
      .where((r) => r.dueAt.lte(now))
      .with((reminders) => after !== null && reminders.where((r) => or(r.dueAt.gt(after.dueAt), and(r.dueAt.eq(after.dueAt), r.memoryId.gt(after.memoryId)))))
      .orderBy([(r) => r.dueAt.asc(), (r) => r.memoryId.asc()])
      .limit(REMINDER_BATCH)
      .all();
    const ids = rows.map(({ memoryId }) => memoryId);
    const memories = await this.prisma.db.orm.public.Memory.where((m) => m.id.in(ids)).all();
    const byId = new Map(memories.map((memory) => [memory.id, memory]));

    const due: DueReminder[] = [];
    for (const { memoryId, userId, kind, dueAt } of rows) {
      const memory = byId.get(memoryId);
      if (memory?.status === "active" && isUnexpired(memory, now) && dueAt) {
        due.push({ userId, memoryId, content: memory.content, kind, dueAt });
      } else {
        await this.prisma.db.orm.public.Reminder.where({ memoryId }).updateAndCount({ status: "cancelled" });
      }
    }
    const last = rows.at(-1);
    return { due, last: rows.length === REMINDER_BATCH && last?.dueAt ? { dueAt: last.dueAt, memoryId: last.memoryId } : null };
  }

  /**
   * Tasks once waited for a yes that nothing came of. Now each is a question itself when it is due. Those that come once
   * and were asked about already are over.
   */
  async releaseWaiting(): Promise<void> {
    const waiting = this.prisma.db.orm.public.Reminder.where({ status: "waiting_approval" });
    await waiting.where((r) => and(r.repeatRule.isNull(), r.lastRunAt.isNotNull())).updateAndCount({ status: "done", needsApproval: false });
    await waiting.updateAndCount({ status: "pending", needsApproval: false });
  }

  /**
   * Whether something can be put at the end of the chat. Not while a reply is open there, which has to stay
   * the latest message. One that the user paused and left is given up after a while, as for longer work.
   */
  async isChatFree(userId: string, tx: Pick<Transaction, "orm"> = this.prisma.db): Promise<boolean> {
    return !(await openReply(tx, userId));
  }

  /**
   * Tells the user, and notes that they were told, or neither: a crash in between would otherwise lose the
   * reminder, or bring it twice. False when another server was faster, the user changed it, or a reply is open.
   */
  async postReminder({ userId, memoryId, dueAt }: DueReminder, text: string, now = new Date()): Promise<boolean> {
    const timezone = await this.getUserTimezone(userId);
    return changeForUser(this.prisma, userId, async (tx) => {
      const reminder = await tx.orm.public.Reminder.where({ memoryId, status: "pending", dueAt }).forUpdate().first();
      if (!reminder) return false;
      if (!(await this.isChatFree(userId, tx))) return false;
      const latest = await latestMessage(tx, userId);
      if (latest?.status === "paused") await stopReply(tx, latest);

      await tx.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "assistant", text, status: "finished", steps: [] });
      const next = reminder.repeatRule ? nextOccurrence(reminder.repeatRule, dueAt, now, timezone) : null;
      await tx.orm.public.Reminder.where({ memoryId }).updateAndCount(next ? { ...next, lastRunAt: now } : { lastRunAt: now, status: "done" });
      return true;
    });
  }

  /**
   * The oldest messages that have not been read for episodes yet, without those the user wants forgotten and
   * those with content from a connected account, such as email. Only up to a call that is still open: there is
   * no summary of it yet, and nobody would come back for it.
   */
  async getMessagesForEpisodes(userId: string): Promise<Models.public_ChatMessage[]> {
    const progress = await this.prisma.db.orm.public.EpisodeProgress.first({ userId });
    const rows = await this.prisma.db.orm.public.ChatMessage.where({ userId, hiddenFromAi: false })
      .where((m) => m.sourceConnectionId.isNull())
      .where((m) => or(m.status.isNull(), m.status.eq("finished"), m.status.eq("stopped")))
      .where((m) => m.position.gt(progress?.upTo ?? 0))
      .orderBy((m) => m.position.asc())
      .limit(MEMORY_LIMITS.episodeTriggerCount)
      .all();
    const open = rows.findIndex(isOpen);
    return open === -1 ? rows : rows.slice(0, open);
  }

  /**
   * Takes something out of the summary of the chat. False when the summary is no longer the one that
   * `after` was made from: the chat may have been summarized further in the meantime.
   */
  async replaceSummaryText(userId: string, before: string, after: string): Promise<boolean> {
    const changed = await this.prisma.db.orm.public.ChatSummary.where({ userId, text: before })
      .updateAndCount({ text: after });
    return changed > 0;
  }

  async listEpisodic(userId: string, limit = 50): Promise<MemoryItem[]> {
    const rows = await this.prisma.db.orm.public.Memory.where({
      userId,
      type: "episodic",
      status: "active",
    })
      .orderBy((m) => m.updatedAt.desc())
      .limit(limit)
      .all();
    return rows.map((r) => toMemoryItem(r));
  }

  /** Changes what an episode says. Null takes the whole episode away. */
  async rewriteEpisode(
    userId: string,
    { id, data }: MemoryItem,
    next: { title: string; content: string; outcome?: string } | null,
  ): Promise<void> {
    if (!next) {
      await this.prisma.db.orm.public.Memory.where({ id, userId }).deleteAll();
      await this.pinecone.deleteMemories(userId, [id]);
      return;
    }
    const { outcome: _, ...rest } = data;
    const updated = await this.prisma.db.orm.public.Memory.where({ id, userId }).updateFirst({
      content: next.content,
      data: { ...rest, title: next.title, ...(next.outcome && { outcome: next.outcome }) } as MemoryRow["data"],
      needsIndexing: true,
    });
    if (updated) await this.index(userId, id);
  }

  /** Puts a memory in Pinecone. When that does not work, `indexMissing` does it later. */
  private async index(userId: string, id: string): Promise<void> {
    if (!this.pinecone.isConfigured) return;
    const row = await this.prisma.db.orm.public.Memory.first({ id, userId });
    if (row) await this.indexRows([row]);
  }

  /**
   * Puts in Pinecone what it does not have yet: what failed before, and what was saved before Pinecone was
   * set up. It takes some at a time, of all users. Gives where to go on, or null when it has seen them all.
   * What fails stays for the next round, and does not hold up the others.
   */
  async indexMissing(after: string | null): Promise<string | null> {
    if (!this.pinecone.isConfigured) return null;
    let missing = this.prisma.db.orm.public.Memory.where({ needsIndexing: true });
    if (after) missing = missing.where((m) => m.id.gt(after));
    const rows = await missing.orderBy((m) => m.id.asc()).limit(MEMORY_LIMITS.indexBatchSize).all();

    // Those from before the column was added all say that they are missing, also the ones never searched for.
    const prospectiveIds = rows.filter(({ type }) => type === "prospective").map(({ id }) => id);
    const topics =
      prospectiveIds.length > 0
        ? await this.prisma.db.orm.public.Reminder.where({ triggerType: "topic", status: "pending" })
            .where((r) => r.memoryId.in(prospectiveIds))
            .all()
        : [];
    const topicIds = new Set(topics.map(({ memoryId }) => memoryId));
    const isSearched = ({ id, type, status }: MemoryRow) =>
      status === "active" && (type === "semantic" || type === "episodic" || topicIds.has(id));

    for (const row of rows.filter((row) => !isSearched(row))) {
      // It may be there from before it was replaced or done.
      const isGone = row.type === "procedural" || (await this.pinecone.deleteMemories(row.userId, [row.id]));
      if (isGone) await this.markIndexed([row]);
    }
    await this.indexRows(rows.filter(isSearched));
    return rows.length === MEMORY_LIMITS.indexBatchSize ? (rows.at(-1)?.id ?? null) : null;
  }

  private async indexRows(rows: MemoryRow[]): Promise<void> {
    const saved = await this.pinecone.upsertMemories(
      rows.map((row) => ({ userId: row.userId, id: row.id, type: row.type, text: indexTextOf(row) })),
    );
    const outdated = await this.markIndexed(rows.filter(({ id }) => saved.has(id)));
    for (const { id, userId } of outdated) {
      // It was changed, forgotten or replaced on its way there, so Pinecone may have the older text now.
      const isActive = await this.prisma.db.orm.public.Memory.where({ id, status: "active" })
        .updateAndCount({ needsIndexing: true });
      if (!isActive) await this.pinecone.deleteMemories(userId, [id]);
    }
  }

  /** Gives those that are no longer what was read. */
  private async markIndexed(rows: MemoryRow[]): Promise<MemoryRow[]> {
    const outdated: MemoryRow[] = [];
    for (const row of rows) {
      const { id, updatedAt } = row;
      // The time stays, because the user sees it, and newer memories come first in a search.
      const marked = await this.prisma.db.orm.public.Memory.where({ id, updatedAt })
        .updateAndCount({ needsIndexing: false, updatedAt });
      if (!marked) outdated.push(row);
    }
    return outdated;
  }

  /**
   * A reply and what the user said since the one before it, or a call. Without what the user has had
   * forgotten, and null when nothing is left.
   */
  async getExchange(userId: string, replyId: string): Promise<Exchange | null> {
    const assistantMessage = await this.prisma.db.orm.public.ChatMessage.first({ id: replyId, userId });
    if (!assistantMessage || assistantMessage.hiddenFromAi) return null;
    if (assistantMessage.callSeconds !== null) {
      // What was said of a mail stands between the words of the user, and cannot be told from them.
      return assistantMessage.sourceConnectionId === null ? { userMessages: [assistantMessage], assistantMessage: null, position: assistantMessage.position, isAnswerRead: true } : null;
    }
    if (assistantMessage.role !== "assistant") return null;
    const earlier = await this.prisma.db.orm.public.ChatMessage.where({ userId })
      .where((m) => m.position.lt(assistantMessage.position))
      .orderBy((m) => m.position.desc())
      .limit(MOST_EARLIER_MESSAGES)
      .all();
    // A reminder or the answer to longer work came by itself, and does not mean that a message was read.
    const lastRead = earlier.findIndex(
      ({ role, status }, index) => role === "assistant" && status === "finished" && earlier[index + 1]?.role === "user",
    );
    const userMessages = (lastRead === -1 ? earlier : earlier.slice(0, lastRead))
      .filter((row) => row.role === "user" && row.callSeconds === null && !row.hiddenFromAi)
      .reverse();
    if (userMessages.length === 0) return null;
    // "Yes, both" means nothing without what it answers. A mail is never read for that.
    const isShort = userMessages.reduce((sum, { text }) => sum + text.length, 0) < SHORT_ANSWER;
    const isAnswerRead = !hasOutsideWords(assistantMessage) || (isShort && assistantMessage.sourceConnectionId === null);
    return { userMessages, assistantMessage, position: assistantMessage.position, isAnswerRead };
  }

  /** Notes that facts were looked for up to this message. */
  async markFactsRead(userId: string, position: number, begunAt: Date): Promise<void> {
    await this.withUserLock(userId, async (tx) => {
      if (await isDeletedSince(tx, userId, begunAt)) return;
      const { EpisodeProgress } = tx.orm.public;
      const before = await EpisodeProgress.first({ userId });
      if ((before?.factsUpTo ?? 0) >= position) return;
      await EpisodeProgress.upsert({ create: { userId, upTo: 0, factsUpTo: position }, update: { factsUpTo: position } });
    });
  }

  /**
   * Answers and calls since `since` in which nobody has looked for facts, the oldest first. Without those of users from
   * before that was noted, because all of their last day would be read again.
   */
  async unreadForFacts(since: Date): Promise<{ userId: string; replyId: string }[]> {
    const rows = await this.prisma.db.orm.public.ChatMessage.where((m) => m.createdAt.gt(since))
      .where((m) => or(and(m.role.eq("assistant"), m.status.eq("finished")), and(m.callSeconds.isNotNull(), m.leaseExpiresAt.isNull())))
      .select("id", "userId", "position")
      .orderBy((m) => m.position.asc())
      .limit(MOST_UNREAD)
      .all();
    const progress = await this.prisma.db.orm.public.EpisodeProgress.where((p) => p.userId.in([...new Set(rows.map(({ userId }) => userId))])).all();
    const readUpTo = new Map(progress.map(({ userId, factsUpTo }) => [userId, factsUpTo ?? Number.MAX_SAFE_INTEGER]));
    return rows.flatMap(({ id, userId, position }) => (position > (readUpTo.get(userId) ?? 0) ? [{ userId, replyId: id }] : []));
  }

  /** Takes away reminders that are long over. What they were about would otherwise stay for good, and nobody sees it. */
  async deleteOldReminders(before: Date): Promise<void> {
    const { Memory, Reminder } = this.prisma.db.orm.public;
    const old = await Reminder.where((r) => r.status.in(["done", "cancelled"]))
      .where((r) => r.updatedAt.lt(before))
      .select("memoryId")
      .limit(MOST_UNREAD)
      .all();
    if (old.length === 0) return;
    const ids = old.map(({ memoryId }) => memoryId);
    await Reminder.where((r) => r.memoryId.in(ids)).deleteAndCount();
    await Memory.where((m) => m.id.in(ids)).deleteAndCount();
  }

  /** What these memories say. Those that are not there, or not of this user, are left out. */
  async contentsOf(userId: string, ids: string[]): Promise<string[]> {
    const rows = await this.prisma.db.orm.public.Memory.where({ userId }).where((m) => m.id.in(ids)).select("content").all();
    return rows.map(({ content }) => content);
  }

  /** Gets the latest messages between two timestamps, oldest first (for auto-run summary tasks). */
  async getMessagesBetween(userId: string, from: Date, to: Date): Promise<Models.public_ChatMessage[]> {
    const rows = await this.prisma.db.orm.public.ChatMessage.where({
      userId,
      hiddenFromAi: false,
    })
      .where((m) => m.sourceConnectionId.isNull())
      .where((m) =>
        and(
          or(m.status.isNull(), m.status.neq("replaced")),
          m.createdAt.gte(from),
          m.createdAt.lte(to),
        ),
      )
      .orderBy((m) => m.position.desc())
      .limit(100)
      .all();
    return rows.reverse();
  }

  /**
   * Deletes all that Postgres has of a user, so that nothing of it can be read any more. What other services have is noted
   * in `AccountDeletion`, and `DeletionService` goes on with it. Whatever writes about a user takes one of the two locks,
   * so it is either over by now, or finds that its messages are gone.
   */
  async deleteAllUserData(userId: string): Promise<void> {
    await changeForUser(this.prisma, userId, async (tx) => {
      await lockMemories(tx, userId);
      const { orm } = tx;
      const connections = await orm.public.ConnectorConnection.where({ userId }).all();
      const attempts = await orm.public.ConnectionAttempt.where({ userId }).all();
      const known = await orm.public.AccountDeletion.first({ userId });
      const ids = [...connections, ...attempts].map(({ vendorConnectionId }) => vendorConnectionId);
      const values = { vendorConnectionIds: [...new Set([...(known?.vendorConnectionIds ?? []), ...ids])], doneAt: null, createdAt: new Date() };
      await orm.public.AccountDeletion.upsert({ create: { userId, isAccount: false, ...values }, update: values });

      await orm.public.ConnectorConnection.where({ userId }).deleteAll();
      await orm.public.ConnectionAttempt.where({ userId }).deleteAll();
      await orm.public.AuditLogEntry.where({ userId }).deleteAll();
      await orm.public.Reminder.where({ userId }).deleteAll();
      await orm.public.Memory.where({ userId }).deleteAll();
      await orm.public.ForgottenMemory.where({ userId }).deleteAll();
      await orm.public.EpisodeProgress.where({ userId }).deleteAll();
      await orm.public.ChatSummary.where({ userId }).deleteAll();
      // Their subtasks go with them, so whatever still works on one can save nothing more.
      await orm.public.Job.where({ userId }).deleteAll();
      await orm.public.PushToken.where({ userId }).deleteAll();
      await orm.public.Presence.where({ userId }).deleteAll();
      await orm.public.ReportedReply.where({ userId }).deleteAll();
      // Today stays, or this would give them the whole day once more.
      await orm.public.Usage.where({ userId }).where((usage) => usage.day.lt(dayOf())).deleteAll();
      await deleteFiles(tx, userId);
      await orm.public.ChatMessage.where({ userId }).deleteAll();
      await orm.public.UserProfile.where({ id: userId }).deleteAll();
    });
    this.logger.log(`Deleted all data for user ${userId}`);
  }

  /** Has all memories of a user put in Pinecone once more. */
  async indexAgain(userId: string): Promise<void> {
    await this.prisma.db.orm.public.Memory.where({ userId, status: "active" }).updateAndCount({ needsIndexing: true });
  }
}
