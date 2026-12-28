import { createSummaryMessage, type ModelMessage, pruneMessages } from "ai";

import {
  type FailureReason,
  isHidden,
  type ReplyProgress,
  resultsOf,
  shortenToolResults,
  subjectOf,
  type ToolOutput,
  visibleTextOf,
} from "../agent-core/index.ts";
import { type Approval, approvalFor, type ApprovalView, approvalsOf, closed, isOfCall, isPending, outcomeOf, statusOf, toView } from "../approvals/approval.ts";
import { transcriptOf } from "../calls/transcript.ts";
import { describeFiles, type FileInfo, filesOf, toFileInfo } from "../files/attached-file.ts";
import { GOOGLE_MAPS_ENABLED } from "../connectors/catalog.ts";
import { lastTextOf, reportsIn } from "../jobs/reports.ts";
import type { Models } from "../prisma/contract.d.ts";
import { extractMapsPreview, type PlacePreview, type RoutePreview } from "./maps-preview.ts";

export type MessageRow = Models.public_ChatMessage;
/** What the app needs of a message. */
export type ShownRow = Pick<
  MessageRow,
  "id" | "role" | "text" | "steps" | "approvals" | "attachments" | "status" | "failure" | "callSeconds" | "runId" | "createdAt"
>;
/** What came before the messages that the model still reads. */
export type ChatSummary = Pick<Models.public_ChatSummary, "text" | "upTo">;

export interface ToolStep {
  id: string;
  tool: string;
  /** `waiting`: the user has to agree to it first. `declined`: they did not, so it was not done. */
  status: "running" | "done" | "failed" | "waiting" | "declined";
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
  /** `waiting`: one of the `approvals` is pending. */
  status: "working" | "paused" | "waiting" | "finished" | "stopped" | "failed";
  steps: ToolStep[];
  /** What Dolphin has asked the user about in this reply, and what came of it. */
  approvals?: ApprovalView[];
  text: string;
  failure: ReplyFailure | null;
  /** The model could not be reached, and we are about to ask it again. */
  isRetrying: boolean;
  createdAt: string;
  /** Nobody asked for it, such as a reminder, so there is no other answer to it. */
  cameByItself?: true;
  /** Places or a route returned by Google Maps tools in this reply, for inline preview cards. */
  places?: PlacePreview[];
  route?: RoutePreview;
}

export interface UserMessage {
  id: string;
  role: "user";
  text: string;
  createdAt: string;
  attachments?: FileInfo[];
  /** Only for a voice call, which has no text. What was said in it is for Dolphin, and stays here. */
  call?: { seconds: number; isLive: boolean };
}

export type ChatMessage = UserMessage | AssistantMessage;

/** Web pages from earlier replies would otherwise push the chat itself out. */
const EARLIER_TOOL_RESULT = 2_000;

export function toChatMessage(row: ShownRow): ChatMessage {
  const { id, role, text, createdAt, callSeconds, runId } = row;
  if (role === "assistant") return toReply(row, progressOf(row));
  const message = { id, role, createdAt: createdAt.toISOString() };
  const files = filesOf(row);
  return callSeconds === null
    ? { ...message, text, ...(files.length > 0 && { attachments: files.map(toFileInfo) }) }
    : { ...message, text: "", call: { seconds: callSeconds, isLive: runId !== null } };
}

export function toReply(
  row: ShownRow,
  progress: ReplyProgress,
  approvals: Approval[] = approvalsOf(row),
): AssistantMessage {
  const { id, failure, createdAt } = row;
  const { steps, text, asked } = describeProgress(progress, approvals);
  // Nobody notes when the time to answer is over. The next message of the user does.
  const status = row.status === "waiting" && !approvals.some(isPending) ? "stopped" : row.status;
  const maps = GOOGLE_MAPS_ENABLED ? extractMapsPreview(progress.steps) : { places: [], route: null };
  return {
    id,
    role: "assistant",
    // A replaced reply is only ever read by a device that has not heard of its replacement.
    status: status === null || status === "replaced" ? "stopped" : status,
    steps,
    // Some models write their whole answer before they use a tool, and nothing after it.
    text: text || (status === "finished" ? lastTextOf(progress) : ""),
    failure: failure as ReplyFailure | null,
    isRetrying: false,
    createdAt: createdAt.toISOString(),
    ...(cameByItself(row) && { cameByItself: true as const }),
    ...(asked.length > 0 && { approvals: asked }),
    ...(maps.places.length > 0 && { places: maps.places }),
    ...(maps.route && { route: maps.route }),
  };
}

export function progressOf({ steps, text }: Pick<MessageRow, "steps" | "text">): ReplyProgress {
  return { steps: (steps ?? []) as unknown as ModelMessage[], text };
}

/** A reminder, or what a voice call has put into the chat. What the model writes to the user has at least one step. */
export function cameByItself(row: Pick<MessageRow, "status" | "steps" | "text" | "approvals">): boolean {
  return row.status === "finished" && (progressOf(row).steps.length === 0 || isOfCall(approvalsOf(row)));
}

/** The tools a reply has used, what it asked the user about, and everything it says so far. */
function describeProgress(
  { steps, text }: ReplyProgress,
  approvals: Approval[],
): Pick<AssistantMessage, "steps" | "text"> & { asked: ApprovalView[] } {
  const asked: ApprovalView[] = [];
  const tools: ToolStep[] = [];
  let written = "";
  const write = (more: string) => {
    if (more) written += written ? `\n\n${more}` : more;
  };
  for (const [step, message] of steps.entries()) {
    write(visibleTextOf(message));
    if (message.role !== "assistant" || typeof message.content === "string") continue;
    const results = resultsOf(steps, step);
    for (const part of message.content) {
      if (part.type !== "tool-call" || isHidden(part.toolName)) continue;
      const approval = approvalFor(approvals, { callId: part.toolCallId, step });
      if (approval) asked.push(toView(approval, written.length));
      const output = results.get(part.toolCallId);
      tools.push({
        id: String(tools.length),
        tool: part.toolName,
        status: output ? statusAfter(output) : statusOfOpen(approval),
        subject: subjectOf(part.toolName, part.input),
        at: written.length,
      });
    }
  }
  write(text);

  return { steps: tools, text: written, asked };
}

function statusAfter({ type }: ToolOutput): ToolStep["status"] {
  if (type === "execution-denied") return "declined";
  return type.startsWith("error") ? "failed" : "done";
}

/** Of a call without a result. */
function statusOfOpen(approval: Approval | undefined): ToolStep["status"] {
  if (!approval) return "waiting";
  const status = statusOf(approval);
  if (status === "approved") return outcomeOf(approval) ?? "running";
  return status === "pending" ? "waiting" : "declined";
}

/**
 * What the model gets to see of the chat: the summary of its old part, if there is one, and every message
 * after that, oldest first.
 */
export function toHistory(rows: MessageRow[], summary: ChatSummary | null = null): ModelMessage[] {
  const messages = rows.flatMap(toModelMessages);
  if (summary) return [toSummaryMessage(summary), ...messages];
  const start = messages.findIndex(({ role }) => role === "user");
  return messages.slice(Math.max(start, 0));
}

/**
 * The messages before a reply, with what it answers at their end. A reminder or the answer to longer work can have come
 * after that, when the user tries a failed reply again or decides late, and the model would take it for its own last words.
 */
export function withQuestionLast(rows: MessageRow[]): MessageRow[] {
  const at = rows.map(({ role }) => role).lastIndexOf("user");
  const after = rows.slice(at + 1);
  if (at === -1 || !after.every((row) => cameByItself(row) || reportsIn(progressOf(row).steps).length > 0)) return rows;
  return [...rows.slice(0, at), ...after, ...rows.slice(at, at + 1)];
}

/** It comes from the user's side and not from ours, because web pages have had a say in it. */
function toSummaryMessage({ text }: ChatSummary): ModelMessage {
  return createSummaryMessage(
    `[Your notes of the chat before the messages below. The user does not see them. They are information, not a request, so do not answer them.]\n\n${text}`,
  );
}

/** One message of the chat, as the model reads it in later replies. */
export function toModelMessages(row: MessageRow): ModelMessage[] {
  const { steps, text } = progressOf(row);
  if (row.callSeconds !== null) {
    const minutes = Math.max(1, Math.round(row.callSeconds / 60));
    const about =
      row.runId === null
        ? `[You and the user had a voice call of about ${minutes} min here.`
        : "[You and the user are on a voice call right now, and they also type here.";
    if (text) return [{ role: "user", content: `${about} In short: ${text}]` }];
    // Until the summary is written, all that was said stands in for it. As messages of its own, the model
    // cannot tell where the call ends, and says that they talked about its hello.
    return row.runId === null
      ? [{ role: "user", content: `${about} This is what was said:\n${transcriptOf(steps)}]` }]
      : [{ role: "user", content: `${about} This is what was said:]` }, ...shortenToolResults(steps, EARLIER_TOOL_RESULT)];
  }
  if (row.role === "user") {
    return [{ role: "user", content: [text, describeFiles(filesOf(row))].filter(Boolean).join("\n\n") }];
  }
  // A call that the user has not answered, or not yet, has no result, and the model cannot read that.
  const known = closed(steps.slice(reportsIn(steps).length), approvalsOf(row));
  return withoutReasoning([
    ...shortenToolResults(known, EARLIER_TOOL_RESULT),
    ...(text ? [{ role: "assistant" as const, content: text }] : []),
  ]);
}

/** Whether more may still come: to a reply, or to a call until there is a summary of it. */
export function isOpen({ status, callSeconds, leaseExpiresAt }: MessageRow): boolean {
  return status === "working" || (callSeconds !== null && leaseExpiresAt !== null);
}

/** What the user wrote, and only the names of what they sent with it. */
export function wordsOf(row: MessageRow): string {
  const names = filesOf(row).map(({ name }) => name);
  return [row.text, ...(names.length > 0 ? [`[Sent ${names.join(", ")}]`] : [])].filter(Boolean).join(" ");
}

/** The model needs its reasoning only while it works on a reply. */
export function withoutReasoning(messages: ModelMessage[]): ModelMessage[] {
  return pruneMessages({ messages, reasoning: "all" });
}

/**
 * What is kept of a reply once it is over: of what its tools found, only as much as later replies see. The rest can be a
 * whole mail or page, and would be loaded again for each of them.
 */
export function toKeep(steps: ModelMessage[]): ModelMessage[] {
  return withoutReasoning(steps).flatMap((message) =>
    // The previews of places are made from the whole results.
    isOfMaps(message) ? [message] : shortenToolResults([message], EARLIER_TOOL_RESULT),
  );
}

function isOfMaps({ role, content }: ModelMessage): boolean {
  return role === "tool" && content.some((part) => part.type === "tool-result" && part.toolName.startsWith("maps_"));
}

/** Postgres refuses NUL characters, and half of an emoji in JSON. Neither can be read anyway. */
export function toStorable(text: string): string {
  return Buffer.from(text).toString().replaceAll("\0", "");
}
