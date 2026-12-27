import type { LanguageModelUsage, ModelMessage } from "ai";

import type { Budget } from "../providers/costs.ts";
import type { CalendarAccess } from "../tools/calendar-access.ts";
import type { CallLine } from "../tools/call.ts";
import type { DocsAccess } from "../tools/docs-access.ts";
import type { DriveAccess } from "../tools/drive-access.ts";
import type { GithubAccess } from "../tools/github-access.ts";
import type { LinkedinAccess } from "../tools/linkedin-access.ts";
import type { MailAccess } from "../tools/mail-access.ts";
import type { MapsAccess } from "../tools/maps-access.ts";
import type { MemoryAccess } from "../tools/memory-access.ts";
import type { ToolCall } from "../tools/plugins.ts";
import type { SheetsAccess } from "../tools/sheets-access.ts";
import type { WorkDesk } from "../tools/work.ts";
import type { SpeakingStyle } from "./instructions.ts";

/** How far a reply has got. Pass it back to `runAgent` to go on from there. */
export interface ReplyProgress {
  /** Every finished step: what the model wrote, its tool calls and their results. */
  steps: ModelMessage[];
  /** What the model wrote in the step it has not finished. */
  text: string;
}

type AgentRole = "dolphin" | "caller" | "helper" | "writer" | "summarizer" | "callSummarizer";

export interface AgentInput {
  /** The conversation up to and including the message to answer. */
  history: ModelMessage[];
  progress?: ReplyProgress;
  /** Who the reply is for. */
  userId?: string;
  /** The user's IANA time zone, such as Asia/Kolkata. */
  timeZone?: string;
  /** What Dolphin always knows of the user: pinned facts, rules and upcoming reminders. */
  memoryContext?: string;
  /** What the memory tools of this reply do. Without it, Dolphin has no memory. */
  memoryAccess?: MemoryAccess;
  /** The Gmail of the user. Without it, Dolphin can only say where to connect it. */
  mail?: MailAccess;
  /** The Google Calendar of the user. Without it, Dolphin can only say where to connect it. */
  calendar?: CalendarAccess;
  /** The Google Drive of the user. Without it, Dolphin can only say where to connect it. */
  drive?: DriveAccess;
  /** The Google Docs of the user. Without it, Dolphin can only say where to connect it. */
  docs?: DocsAccess;
  /** The Google Sheets of the user. Without it, Dolphin can only say where to connect it. */
  sheets?: SheetsAccess;
  /** The Google Maps connection of the user. Without it, Dolphin can only say where to connect it. */
  maps?: MapsAccess;
  /** The GitHub connection of the user. Without it, Dolphin can only say where to connect it. */
  github?: GithubAccess;
  /** The LinkedIn connection of the user. Without it, Dolphin can only say where to connect it. */
  linkedin?: LinkedinAccess;
  /**
   * Whether the user has to agree before this call is carried out. Then the run ends with `waiting`, and the call
   * is in the last step without a result. Whoever goes on has to add one first.
   */
  needsApproval?: (call: ToolCall) => Promise<boolean>;
  /**
   * A helper does one part of longer work for Dolphin. It only reads, and reports. The writer turns the
   * reports into an answer, and uses no tools. The summarizer keeps the notes of a long chat. The caller
   * is Dolphin on a voice call, and the call summarizer writes what was said in one.
   */
  role?: AgentRole;
  /**
   * Opens the desk where Dolphin hands over longer work, anew for each step. Without it, Dolphin does
   * everything itself.
   */
  desk?: () => WorkDesk;
  /** The voice call that a caller is on, and how to speak on it. */
  line?: CallLine;
  style?: SpeakingStyle;
  /**
   * Called at most once, when the history no longer fits in what the model can read. Returns the history
   * to go on with, which is shorter. Without it, the oldest messages are left out.
   */
  compact?: () => Promise<ModelMessage[]>;
  /** Nobody is looking at this one, so it lets the replies go first when the model is busy. */
  isBackground?: boolean;
  /** From then on it has to answer with what it has. Without it, that is a few minutes after the start. */
  wrapUpAt?: Date;
  /** What is left of the day of the user. When it is used up, the reply has to answer with what it has. */
  budget?: Budget;
  signal?: AbortSignal;
  limits?: Partial<AgentLimits>;
}

export interface AgentLimits {
  /** Tries for one step before the run fails. */
  attempts: number;
  /** The first wait between tries. Each later wait is twice as long. */
  retryDelayMs: number;
  /** How long at least it is tried again when the provider gets too much. That passes by itself within a minute. */
  busyMs: number;
  /** Silence from the model, before or during its answer, that counts as a lost connection. */
  modelSilenceMs: number;
  toolMs: number;
  /** After this a reply may use no more tools, and has to answer. */
  finishAfterMs: number;
}

/**
 * - `busy`: the model provider is limiting how much we may ask.
 * - `unavailable`: the model could not be reached, or kept dropping the connection.
 * - `empty`: the model answered with nothing.
 * - `refused`: the provider blocked the answer.
 * - `internal`: a mistake in our setup or code, which trying again will not fix.
 */
export type FailureReason = "busy" | "unavailable" | "empty" | "refused" | "internal";

export interface Failure {
  reason: FailureReason;
  /** For the logs. It may hold provider details, so never show it to the user. */
  message: string;
}

export type AgentEvent =
  | { type: "text"; text: string }
  /**
   * The unfinished text is now this. Sent when going on from a text that was cut off mid-word: the
   * last word is gone, and the first new ones are in its place.
   */
  | { type: "rewind"; text: string }
  | { type: "tool-call"; callId: string; tool: string; input: unknown }
  | { type: "tool-result"; callId: string; tool: string; output: unknown }
  | { type: "tool-error"; callId: string; tool: string; message: string }
  /** It is not carried out, because the user has to agree first. */
  | { type: "tool-held"; callId: string }
  /** A step is finished. Its messages replace the unfinished text and tool calls. */
  | {
      type: "step";
      messages: ModelMessage[];
      usage: LanguageModelUsage;
      /** How much was sent, by the count that decides whether it is too much: with the instructions and the tools. */
      sentTokens?: number;
    }
  | { type: "retrying"; attempt: number; delayMs: number; failure: Failure }
  | { type: "finished" }
  /** Some calls of the last step have no result: the user has to agree to them. */
  | { type: "waiting" }
  | { type: "cancelled" }
  | { type: "failed"; failure: Failure };
