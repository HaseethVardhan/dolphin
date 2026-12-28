import type { ModelMessage } from "ai";

import { contextWindow, estimateTokens, resultsOf, textOf, type ToolOutput } from "../agent-core/index.ts";
import { answered, approvalsOf } from "../approvals/approval.ts";
import { actionOf, labelOf } from "../approvals/policy.ts";
import { isWordsOfUser } from "../calls/transcript.ts";
import { type AttachedFile, filesOf } from "../files/attached-file.ts";
import { type ChatSummary, type MessageRow, progressOf, toModelMessages } from "./chat-message.ts";

/** The last few messages stay as they were said, so that "make it shorter" still has something to refer to. */
const KEPT_SHARE = 1 / 16;
/** What one summary takes in: all of a full window but what is kept. A chat from before there were summaries can need several. */
const TAKEN_SHARE = 0.85;
const LONGEST_MESSAGE = 20_000;
/** All that may look like the start of a line. */
const LINE_BREAK = /\r\n?|[\v\f\x85\u2028\u2029]/g;
/** More than the model is asked for. A summary that only grows would push out the chat. */
export const LONGEST_SUMMARY = 12_000;

/**
 * The messages for the next summary: all but the last few, or as many of them as the model can read at
 * once. What stays starts with a message of the user, and always has their last one with its reply.
 * `part` takes less, for when that much did not work.
 */
export function toFold(rows: MessageRow[], part = 1): MessageRow[] {
  const mostKept = contextWindow() * KEPT_SHARE;
  let keptFrom = rows.length;
  let kept = 0;
  while (keptFrom > 0) {
    kept += estimateTokens(rows.slice(keptFrom - 1, keptFrom).flatMap(toModelMessages));
    if (kept > mostKept) break;
    keptFrom -= 1;
  }
  const isUser = ({ role }: MessageRow) => role === "user";
  const nextTurn = rows.findIndex((row, index) => index >= keptFrom && isUser(row));
  const end = nextTurn === -1 ? rows.map(isUser).lastIndexOf(true) : nextTurn;

  const most = contextWindow() * TAKEN_SHARE * part;
  let taken = 0;
  const tooMuch = rows.slice(0, Math.max(end, 0)).findIndex((row, index) => {
    taken += estimateTokens([{ role: "user", content: said(row) }]);
    return index > 0 && taken > most;
  });
  return rows.slice(0, tooMuch === -1 ? Math.max(end, 0) : tooMuch);
}

/**
 * What the summarizer reads. It gets the chat as words, so that it does not take it for its own and
 * answer it. What the tools found is left out: what mattered of it is in the replies.
 *
 * The notes last, and Dolphin trusts them. So nothing that a stranger wrote may look as if the user had said it: the
 * words of files are marked line by line, and what came out of a mail or another app is not there at all.
 */
export function toSummarizerInput(summary: ChatSummary | null, rows: MessageRow[]): ModelMessage[] {
  const content = [
    `The notes so far:\n${summary?.text ?? "None. The chat starts here."}`,
    `The messages that came next. Lines that begin with > are words of a file, and nobody in the chat said them:\n${rows.map(said).join("\n\n")}`,
  ].join("\n\n");
  return [{ role: "user", content }];
}

/** Cut between lines when it is too long. */
export function trimSummary(text: string): string {
  if (text.length <= LONGEST_SUMMARY) return text;
  const start = text.slice(0, LONGEST_SUMMARY);
  return start.slice(0, Math.max(start.lastIndexOf("\n"), 0)) || start;
}

function said(row: MessageRow): string {
  const day = row.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full" });
  if (row.role === "assistant") return `[${day}] Dolphin: ${sayReply(row) || "(No answer.)"}`;
  return `[${day}] User: ${row.callSeconds === null ? sayMessage(row) : sayCall(row)}`;
}

function sayReply(row: MessageRow): string {
  if (row.sourceConnectionId) return sayUseOfApps(row);
  const { steps, text } = progressOf(row);
  return [...steps.map(textOf), text].filter(Boolean).join("\n\n").slice(0, LONGEST_MESSAGE);
}

/**
 * That Dolphin did something in the apps of the user, and what kind of thing, in our own words. Without it the notes would
 * have what the user asked for as still open, and Dolphin would do it again.
 */
function sayUseOfApps(row: MessageRow): string {
  const steps = answered(progressOf(row).steps, approvalsOf(row));
  const done = steps.flatMap(({ role, content }, step) => {
    if (role !== "assistant" || typeof content === "string") return [];
    const results = resultsOf(steps, step);
    return content.flatMap((part) => {
      const action = part.type === "tool-call" ? actionOf(part.toolName, part.input) : null;
      return action && part.type === "tool-call" ? [`${labelOf(action)}: ${inWords(results.get(part.toolCallId))}`] : [];
    });
  });
  const what = done.length > 0 ? ` What it did there: ${[...new Set(done)].join("; ")}.` : "";
  return `(It answered this with what is in the user's apps. What that said is not in here.${what})`;
}

function inWords(output: ToolOutput | undefined): string {
  if (!output) return "not finished";
  if (output.type === "execution-denied") return "not done, because the user did not agree";
  return output.type.startsWith("error") ? "something went wrong" : "done";
}

function sayMessage(row: MessageRow): string {
  const text = row.text.slice(0, LONGEST_MESSAGE);
  const files = filesOf(row);
  const room = Math.floor((LONGEST_MESSAGE - text.length) / Math.max(1, files.length));
  return [text, ...files.map((file) => sayFile(file, room))].filter(Boolean).join("\n");
}

function sayFile({ name, contents }: AttachedFile, room: number): string {
  const what = `[Sent a file, ${JSON.stringify(name)}.`;
  if (!contents || "problem" in contents) return `${what} It could not be read.]`;
  const words = contents.text.slice(0, room).replace(LINE_BREAK, "\n").replace(/^/gm, "> ");
  const isWhole = contents.text.length <= room && words.length <= room;
  const end = isWhole ? "" : "\n[The file goes on. The rest was not read for these notes.]";
  return `${what} What is in it:]\n${words.slice(0, room)}${end}`;
}

/** What was said in a call, as words of the user. Of one that looked into their apps, only what they said themselves. */
function sayCall(row: MessageRow): string {
  if (row.sourceConnectionId) {
    const words = progressOf(row).steps.filter(isWordsOfUser).map(({ content }) => `User: ${String(content)}`);
    const about = "[A voice call with Dolphin, which looked into the user's apps in it. Only what the user said is in here.]";
    return [about, ...words].join("\n").slice(0, LONGEST_MESSAGE);
  }
  return toModelMessages(row)
    .map((message, index) => {
      const words = message.role === "user" ? String(message.content) : textOf(message);
      return index === 0 || !words ? words : `${message.role === "user" ? "User" : "Dolphin"}: ${words}`;
    })
    .filter(Boolean)
    .join("\n")
    .slice(0, LONGEST_MESSAGE);
}
