import { Inject, Injectable, Logger } from "@nestjs/common";

import type {
  ForgetToolInput,
  MemoryAccess,
  RememberToolInput,
  SearchMemoryToolInput,
  UpdateReminderToolInput,
} from "../agent-core/index.ts";
import { MemoryJobsService } from "./memory-jobs.service.ts";
import { buildMemoryPromptSection } from "./memory-prompt.ts";
import { MemoryStore } from "./memory.store.ts";
import type { MemoryItem, MemoryType } from "./memory.types.ts";

/**
 * Coordinates memory retrieval, prompt construction, tool execution, and background jobs.
 * Note: Per user design, only pinned semantic facts, active procedural rules and upcoming 24h
 * reminders are pre-loaded in the system prompt. Other memories are retrieved on demand by the
 * model via the `search_memory` tool. `CompactionService` keeps the summary of a long chat.
 */
@Injectable()
export class MemoryService {
  private readonly logger = new Logger(MemoryService.name);

  constructor(
    @Inject(MemoryStore) private readonly store: MemoryStore,
    @Inject(MemoryJobsService) private readonly jobs: MemoryJobsService,
  ) {}

  /** Loads the always-loaded memory context for the system prompt and builds per-reply tool access. */
  async prepareReplyContext(
    userId: string,
    options: { previousUserMessage?: string; currentUserMessageId?: string } = {},
  ): Promise<{ timeZone: string; memoryContext: string; memoryAccess: MemoryAccess }> {
    let timeZone = "Asia/Kolkata";
    let memoryContext = "";

    try {
      const loaded = await this.store.loadAlwaysLoaded(userId);
      timeZone = loaded.timezone;
      memoryContext = buildMemoryPromptSection(loaded);
    } catch (error) {
      this.logger.warn(
        `Could not load memory context for ${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const sourceIds = options.currentUserMessageId ? [options.currentUserMessageId] : [];
    const memoryAccess: MemoryAccess = {
      userId,
      timezone: timeZone,
      remember: (input) => this.handleRemember(userId, input, sourceIds),
      searchMemory: (input) => this.handleSearch(userId, input, options.previousUserMessage),
      forget: (input) => this.handleForget(userId, input),
      updateReminder: (input) => this.handleUpdateReminder(userId, input),
    };

    return { timeZone, memoryContext, memoryAccess };
  }

  /** Triggers non-blocking background extraction and episode check after a reply finishes. */
  onReplyFinished(userId: string, replyId: string): void {
    void this.jobs.enqueueAfterReply(userId, replyId);
  }

  listMemories(userId: string, type?: MemoryType): Promise<MemoryItem[]> {
    return this.store.listActive(userId, type);
  }

  listReminders(userId: string): Promise<MemoryItem[]> {
    return this.store.listReminders(userId);
  }

  async deleteMemory(userId: string, id: string): Promise<{
    deletedIds: string[];
    hiddenMessageIds: string[];
  }> {
    const result = await this.store.forgetMemories(userId, [id]);
    if (result.deletedContents.length > 0) {
      await this.jobs.enqueueScrub(userId, result.deletedContents);
    }
    return { deletedIds: result.deletedIds, hiddenMessageIds: result.hiddenMessageIds };
  }

  updateReminderAction(
    userId: string,
    id: string,
    action: "complete" | "cancel" | "approve" | "reschedule",
    options: { dueAt?: string; repeatRule?: string } = {},
  ): Promise<MemoryItem | null> {
    return this.store.updateReminder(userId, id, action, options);
  }

  registerPushToken(userId: string, token: string, platform: "android" | "ios") {
    return this.store.savePushToken(userId, token, platform);
  }

  removePushToken(userId: string, token: string) {
    return this.store.deletePushToken(userId, token);
  }

  deleteAccountData(userId: string): Promise<void> {
    return this.store.deleteAllUserData(userId);
  }

  private async handleRemember(
    userId: string,
    input: RememberToolInput,
    sourceMessageIds: string[],
  ): Promise<Record<string, unknown>> {
    const result = await this.store.saveMemory(userId, input, sourceMessageIds);
    if (result.warning && !result.memory.id) {
      return { saved: false, message: result.warning };
    }
    return {
      saved: true,
      id: result.memory.id,
      type: result.memory.type,
      content: result.memory.content,
      pinned: result.memory.pinned,
      ...(result.replacedId && { replacedId: result.replacedId }),
      ...(result.memory.reminder && { reminder: result.memory.reminder }),
      ...(result.warning && { warning: result.warning }),
    };
  }

  private async handleSearch(
    userId: string,
    input: SearchMemoryToolInput,
    previousUserMessage?: string,
  ): Promise<Record<string, unknown>> {
    // Spec Section 4: For very short messages, include the previous one in the search query.
    const trimmed = input.query.trim();
    const isShort = trimmed.length < 12 || trimmed.split(/\s+/).length <= 2;
    const effectiveQuery =
      isShort && previousUserMessage && !trimmed.toLowerCase().includes(previousUserMessage.toLowerCase())
        ? `${previousUserMessage.slice(0, 120)} ${trimmed}`
        : trimmed;

    try {
      const results = await this.store.searchMemories(userId, {
        query: effectiveQuery,
        type: input.type,
        fromDate: input.fromDate,
        toDate: input.toDate,
      });
      const matchedTopic = results.some(
        (r) => r.reminder?.triggerType === "topic" && r.reminder.status === "pending",
      );
      return {
        results: results.map((r) => ({
          id: r.id,
          type: r.type,
          content: r.content,
          data: r.data,
          importance: r.importance,
          score: r.score,
          createdAt: r.createdAt,
          ...(r.reminder && { reminder: r.reminder }),
        })),
        ...(matchedTopic && {
          note: "One or more topic reminders matched and have been marked done—be sure to mention them to the user in this reply.",
        }),
        ...(results.length === 0 && {
          note: "No matching memories found. If the user may have said it in another language (Hindi/Telugu/English), try searching again with different words.",
        }),
      };
    } catch (error) {
      this.logger.warn(
        `search_memory failed for ${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {
        results: [],
        note: "Memory search is temporarily unavailable. Reply using what you already have loaded.",
      };
    }
  }

  private async handleForget(
    userId: string,
    input: ForgetToolInput,
  ): Promise<Record<string, unknown>> {
    if (input.ids && input.ids.length > 0) {
      const result = await this.store.forgetMemories(userId, input.ids);
      if (result.deletedContents.length > 0) {
        await this.jobs.enqueueScrub(userId, result.deletedContents);
      }
      return {
        deleted: result.deletedIds.length > 0,
        deletedIds: result.deletedIds,
        hiddenMessageCount: result.hiddenMessageIds.length,
        note:
          result.deletedIds.length > 0
            ? "Permanently deleted from Postgres and Pinecone. Summary and episodes are being updated, and source messages remain visible in chat but are no longer sent to the AI."
            : "No matching memories were found for those IDs.",
      };
    }

    if (!input.query) {
      return { deleted: false, message: "Provide either `ids` or a `query` describing what to forget." };
    }

    const matches = await this.store.searchMemories(userId, {
      query: input.query,
      markTopicRemindersDone: false,
    });
    if (matches.length === 0) {
      return { deleted: false, message: "No matching memories found to forget." };
    }
    if (matches.length > 1) {
      return {
        deleted: false,
        needsClarification: true,
        candidates: matches.map((m) => ({ id: m.id, type: m.type, content: m.content })),
        message: "Multiple memories matched. Ask the user which one(s) to forget before calling forget again with `ids`.",
      };
    }

    const target = matches[0]!;
    const result = await this.store.forgetMemories(userId, [target.id]);
    if (result.deletedContents.length > 0) {
      await this.jobs.enqueueScrub(userId, result.deletedContents);
    }
    return {
      deleted: true,
      deletedIds: result.deletedIds,
      deletedContent: target.content,
      hiddenMessageCount: result.hiddenMessageIds.length,
      note: "Permanently deleted from Postgres and Pinecone. Summary and episodes are being updated, and source messages remain visible in chat but are no longer sent to the AI.",
    };
  }

  private async handleUpdateReminder(
    userId: string,
    input: UpdateReminderToolInput,
  ): Promise<Record<string, unknown>> {
    try {
      const updated = await this.store.updateReminder(userId, input.id, input.action, {
        dueAt: input.dueAt,
        repeatRule: input.repeatRule,
      });
      if (!updated) {
        return { updated: false, message: "No matching reminder or task found for that ID." };
      }
      return {
        updated: true,
        id: updated.id,
        content: updated.content,
        reminder: updated.reminder,
      };
    } catch (error) {
      return {
        updated: false,
        message: error instanceof Error ? error.message : "Could not update reminder.",
      };
    }
  }
}
