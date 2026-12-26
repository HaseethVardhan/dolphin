import { type ModelMessage, pruneMessages, splitMessages } from "ai";

import {
  type FailureReason,
  type ReplyProgress,
  shortenToolResults,
  subjectOf,
  textOf,
} from "../agent-core/index.ts";
import type { Models } from "../prisma/contract.d.ts";

export type MessageRow = Models.public_ChatMessage;

export interface ToolStep {
  id: string;
  tool: string;
  status: "running" | "done" | "failed";
  /** What it was about, such as the place whose time was checked. */
  subject: string | null;
  /** How much of the reply's text was there before it. */
  at: number;
}

/** `interrupted`: the server stopped several times while it worked on the reply. */
export type ReplyFailure = FailureReason | "interrupted";

/** What the app sees of a reply. Tool data, but for its subject, and provider errors stay here. */
export interface AssistantMessage {
  id: string;
  role: "assistant";
  status: "working" | "paused" | "finished" | "stopped" | "failed";
  steps: ToolStep[];
  text: string;
  failure: ReplyFailure | null;
  /** The model could not be reached, and we are about to ask it again. */
  isRetrying: boolean;
  createdAt: string;
}

export type ChatMessage =
  | { id: string; role: "user"; text: string; createdAt: string }
  | AssistantMessage;

const HISTORY_TOKENS = 48_000;
/** Web pages from earlier replies would otherwise push the chat itself out. */
const EARLIER_TOOL_RESULT = 2_000;

export function toChatMessage(row: MessageRow): ChatMessage {
  const { id, role, text, createdAt } = row;
  return role === "user"
    ? { id, role, text, createdAt: createdAt.toISOString() }
    : toReply(row, progressOf(row));
}

export function toReply(
  { id, status, failure, createdAt }: MessageRow,
  progress: ReplyProgress,
): AssistantMessage {
  return {
    id,
    role: "assistant",
    // A replaced reply is only ever read by a device that has not heard of its replacement.
    status: status === null || status === "replaced" ? "stopped" : status,
    ...describeProgress(progress),
    failure: failure as ReplyFailure | null,
    isRetrying: false,
    createdAt: createdAt.toISOString(),
  };
}

export function progressOf({ steps, text }: Pick<MessageRow, "steps" | "text">): ReplyProgress {
  return { steps: (steps ?? []) as unknown as ModelMessage[], text };
}

/** The tools a reply has used and everything it says so far. */
function describeProgress({ steps, text }: ReplyProgress): Pick<AssistantMessage, "steps" | "text"> {
  const failedCalls = new Set<string>();
  for (const message of steps) {
    if (message.role !== "tool") continue;
    for (const part of message.content) {
      if (part.type === "tool-result" && part.output.type.startsWith("error")) {
        failedCalls.add(part.toolCallId);
      }
    }
  }

  const tools: ToolStep[] = [];
  let written = "";
  const write = (more: string) => {
    if (more) written += written ? `\n\n${more}` : more;
  };
  for (const message of steps) {
    const hasToolCalls =
      message.role === "assistant" &&
      typeof message.content !== "string" &&
      message.content.some((part) => part.type === "tool-call");
    // Hide pre-tool-call text from the displayed reply so users do not see duplicate drafts.
    if (!hasToolCalls) write(textOf(message));
    if (message.role !== "assistant" || typeof message.content === "string") continue;
    for (const part of message.content) {
      if (part.type !== "tool-call") continue;
      tools.push({
        id: String(tools.length),
        tool: part.toolName,
        status: failedCalls.has(part.toolCallId) ? "failed" : "done",
        subject: subjectOf(part.toolName, part.input),
        at: written.length,
      });
    }
  }
  write(text);

  return { steps: tools, text: written };
}

/** What the model gets to see of the chat: the newest messages that fit, oldest first. */
export function toHistory(rows: MessageRow[]): ModelMessage[] {
  const messages = rows.flatMap((row): ModelMessage[] => {
    if (row.role === "user") return [{ role: "user", content: row.text }];
    const { steps, text } = progressOf(row);
    return [
      ...shortenToolResults(steps, EARLIER_TOOL_RESULT),
      ...(text ? [{ role: "assistant" as const, content: text }] : []),
    ];
  });
  const { recent } = splitMessages({
    messages: withoutReasoning(messages),
    maxRecentTokens: HISTORY_TOKENS,
    countTokens: estimateTokens,
  });
  const start = recent.findIndex(({ role }) => role === "user");
  return recent.slice(Math.max(start, 0));
}

/** The model needs its reasoning only while it works on a reply. */
export function withoutReasoning(messages: ModelMessage[]): ModelMessage[] {
  return pruneMessages({ messages, reasoning: "all" });
}

/** Three bytes a token is high for English and about right for Indian scripts, so we stay under. */
function estimateTokens(messages: readonly ModelMessage[]): number {
  return Math.ceil(Buffer.byteLength(JSON.stringify(messages)) / 3);
}

/** Postgres refuses NUL characters, and half of an emoji in JSON. Neither can be read anyway. */
export function toStorable(text: string): string {
  return Buffer.from(text).toString().replaceAll("\0", "");
}
