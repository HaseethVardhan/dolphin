import {
  type AlwaysLoadedMemory,
  estimateTextTokens,
  MEMORY_LIMITS,
  type MemoryItem,
} from "./memory.types.ts";

/**
 * Formats the always-loaded portion of memory for the system prompt:
 * 1. Pinned semantic facts (user profile & basic details, up to 20)
 * 2. All active procedural rules (up to 30)
 * 3. Prospective reminders/tasks due in the next 24 hours (or overdue pending/waiting)
 * 4. Rolling short-term chat summary (separate from the 1,500-token memory budget)
 *
 * Unpinned semantic facts, episodic memories, and topic reminders are NOT pre-injected;
 * the model calls `search_memory` whenever it needs them.
 */
export function buildMemoryPromptSection(memory: AlwaysLoadedMemory, now = new Date()): string {
  const parts: string[] = [];
  let memoryTokens = 0;

  const appendIfFits = (section: string): boolean => {
    const tokens = estimateTextTokens(section);
    if (memoryTokens + tokens > MEMORY_LIMITS.loadedTokens && parts.length > 0) return false;
    parts.push(section);
    memoryTokens += tokens;
    return true;
  };

  if (memory.pinnedSemantic.length > 0) {
    const lines = memory.pinnedSemantic.map(formatSemantic);
    appendIfFits(`User profile & pinned facts:\n${lines.join("\n")}`);
  }

  if (memory.procedural.length > 0) {
    const lines = memory.procedural.map(formatProcedural);
    appendIfFits(`User rules (always follow these):\n${lines.join("\n")}`);
  }

  if (memory.upcomingReminders.length > 0) {
    const lines = memory.upcomingReminders.map((item) => formatReminder(item, memory.timezone, now));
    appendIfFits(`Reminders & tasks due in the next 24 hours:\n${lines.join("\n")}`);
  }

  const blocks: string[] = [];
  if (parts.length > 0) {
    blocks.push(
      `Known about the user (the user's current message always overrides older memories):\n${parts.join("\n\n")}`,
    );
  }

  if (memory.summary.trim()) {
    blocks.push(`Summary of earlier conversation:\n${memory.summary.trim()}`);
  }

  return blocks.join("\n\n");
}

function formatSemantic(item: MemoryItem): string {
  const key = typeof item.data.key === "string" ? item.data.key : null;
  return key ? `- [${key}] ${item.content}` : `- ${item.content}`;
}

function formatProcedural(item: MemoryItem): string {
  const trigger = typeof item.data.trigger === "string" ? item.data.trigger : "always";
  return trigger === "always" ? `- ${item.content}` : `- (when: ${trigger}) ${item.content}`;
}

function formatReminder(item: MemoryItem, timezone: string, now: Date): string {
  const r = item.reminder;
  if (!r) return `- ${item.content}`;
  const kindLabel = r.kind === "task" ? "task" : "reminder";
  const statusNote = r.status === "waiting_approval" ? ", waiting approval" : "";
  const due = r.dueAt
    ? formatLocalDateTime(new Date(r.dueAt), timezone)
    : "no time set";
  const overdue = r.dueAt && new Date(r.dueAt) < now && r.status === "pending" ? ", overdue" : "";
  const repeat = r.repeatRule ? `, repeats: ${r.repeatRule}` : "";
  return `- [${r.memoryId}] (${kindLabel}${statusNote}${overdue}${repeat}, due: ${due}) ${item.content}`;
}

export function formatLocalDateTime(date: Date, timezone: string): string {
  try {
    return date.toLocaleString("en-IN", {
      timeZone: timezone,
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return date.toISOString();
  }
}
