import { APICallError, isLoopFinished, RetryError, StreamProviderError, streamText } from "ai";

import { resolveModel } from "../providers/resolve-model.ts";
import { agentTools } from "../tools/index.ts";
import type { AgentEvent, AgentInput } from "./types.ts";

const INSTRUCTIONS = [
  "You are Dolphin, a personal assistant for everyday life and work.",
  "Reply in the language or mix of languages the user uses, and in the same script: when they write Hindi in English letters, you do too.",
  "Keep replies short and easy to read on a phone.",
  "Use your tools for facts you cannot know, such as the current time.",
  "You cannot yet read or send email or messages, use a calendar, set reminders, search the web, open files or remember earlier chats.",
  "Never say you did any of these. Say you cannot do it yet and offer what you can do, such as writing the text.",
].join(" ");

export async function* runAgent({
  messages,
  signal,
}: AgentInput): AsyncGenerator<AgentEvent, void, undefined> {
  const run = new AbortController();

  try {
    const result = streamText({
      model: resolveModel(),
      instructions: INSTRUCTIONS,
      messages,
      tools: agentTools,
      stopWhen: isLoopFinished(),
      abortSignal: signal ? AbortSignal.any([signal, run.signal]) : run.signal,
      onError: () => {},
    });

    for await (const part of result.stream) {
      signal?.throwIfAborted();

      switch (part.type) {
        case "text-delta":
          yield { type: "text", text: part.text };
          break;
        case "tool-call":
          yield {
            type: "tool-call",
            callId: part.toolCallId,
            tool: part.toolName,
            input: part.input,
          };
          break;
        case "tool-result":
          yield {
            type: "tool-result",
            callId: part.toolCallId,
            tool: part.toolName,
            output: part.output,
          };
          break;
        case "tool-error":
          yield {
            type: "tool-error",
            callId: part.toolCallId,
            tool: part.toolName,
            message: errorMessage(part.error),
          };
          break;
        case "finish":
          yield {
            type: "finished",
            finishReason: part.finishReason,
            messages: await result.responseMessages,
            usage: part.totalUsage,
          };
          return;
        case "error":
          throw part.error;
      }
    }
  } catch (error) {
    yield signal?.aborted ? { type: "cancelled" } : toFailure(error);
  } finally {
    run.abort();
  }
}

function toFailure(error: unknown): AgentEvent {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  const isProviderError = APICallError.isInstance(cause) || StreamProviderError.isInstance(cause);
  return {
    type: "failed",
    message: errorMessage(cause),
    retryable: isProviderError && cause.isRetryable,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
