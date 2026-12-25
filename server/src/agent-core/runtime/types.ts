import type { FinishReason, LanguageModelUsage, ModelMessage } from "ai";

export interface AgentInput {
  messages: ModelMessage[];
  signal?: AbortSignal;
}

export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "tool-call"; callId: string; tool: string; input: unknown }
  | { type: "tool-result"; callId: string; tool: string; output: unknown }
  | { type: "tool-error"; callId: string; tool: string; message: string }
  | {
      type: "finished";
      finishReason: FinishReason;
      messages: ModelMessage[];
      usage: LanguageModelUsage;
    }
  | { type: "cancelled" }
  | { type: "failed"; message: string; retryable: boolean };
