import type { LanguageModelUsage, ModelMessage } from "ai";
import type { MemoryAccess } from "../tools/memory-access.ts";

/** How far a reply has got. Pass it back to `runAgent` to go on from there. */
export interface ReplyProgress {
  /** Every finished step: what the model wrote, its tool calls and their results. */
  steps: ModelMessage[];
  /** What the model wrote in the step it has not finished. */
  text: string;
}

export interface AgentInput {
  /** The conversation up to and including the message to answer. */
  history: ModelMessage[];
  progress?: ReplyProgress;
  /** Who the reply is for. */
  userId?: string;
  /** User's IANA timezone (e.g. Asia/Kolkata). */
  timeZone?: string;
  /** Always-loaded memory text (pinned facts, rules, upcoming reminders, chat summary). */
  memoryContext?: string;
  /** Per-reply memory tool handlers. */
  memoryAccess?: MemoryAccess;
  signal?: AbortSignal;
  limits?: Partial<AgentLimits>;
}

/** None of these limit how long a reply may be or how long it may take. */
export interface AgentLimits {
  /** Tries for one step before the run fails. */
  attempts: number;
  /** The first wait between tries. Each later wait is twice as long. */
  retryDelayMs: number;
  /** Silence from the model, before or during its answer, that counts as a lost connection. */
  modelSilenceMs: number;
  toolMs: number;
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
  /** A step is finished. Its messages replace the unfinished text and tool calls. */
  | { type: "step"; messages: ModelMessage[]; usage: LanguageModelUsage }
  | { type: "retrying"; attempt: number; delayMs: number; failure: Failure }
  | { type: "finished" }
  | { type: "cancelled" }
  | { type: "failed"; failure: Failure };
