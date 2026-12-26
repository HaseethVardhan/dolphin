import { setTimeout as delay } from "node:timers/promises";

import {
  type AssistantContent,
  type AssistantModelMessage,
  type FinishReason,
  type LanguageModelUsage,
  type ModelMessage,
  streamText,
  type TypedToolCall,
} from "ai";

import { resolveModel } from "../providers/resolve-model.ts";
import { agentTools } from "../tools/index.ts";
import type { MemoryAccess } from "../tools/memory-access.ts";
import { createWebAccess } from "../tools/web-access.ts";
import { CONTINUE_INSTRUCTION, withoutLastWord } from "./continuation.ts";
import { AgentError, classifyFailure, errorMessage } from "./failure.ts";
import { instructionsOn } from "./instructions.ts";
import { shortenToolResults, textOf } from "./messages.ts";
import { advance } from "./progress.ts";
import type { AgentEvent, AgentInput, AgentLimits, ReplyProgress } from "./types.ts";

const DEFAULT_LIMITS: AgentLimits = {
  attempts: 5,
  retryDelayMs: 1_000,
  modelSilenceMs: 90_000,
  toolMs: 60_000,
};
const MAX_TOOL_OUTPUT = 20_000;

/**
 * Answers the last message of `history`, and runs until the model is done. Every run ends with one
 * `finished`, `cancelled` or `failed` event. Pass each event to `advance` to keep the progress that
 * another run needs to go on from there.
 */
export async function* runAgent({
  history,
  progress: startingPoint = { steps: [], text: "" },
  userId,
  timeZone,
  memoryContext,
  memoryAccess,
  signal,
  limits,
}: AgentInput): AsyncGenerator<AgentEvent, void, undefined> {
  const { attempts, retryDelayMs, ...timeouts } = { ...DEFAULT_LIMITS, ...limits };
  const run = new AbortController();
  const runSignal = signal ? AbortSignal.any([signal, run.signal]) : run.signal;
  let progress = startingPoint;
  let attempt = 1;

  try {
    while (true) {
      try {
        const events = streamStep({
          history,
          progress,
          userId,
          timeZone,
          memoryContext,
          memoryAccess,
          signal: runSignal,
          ...timeouts,
        });
        let next = await events.next();
        while (!next.done) {
          progress = advance(progress, next.value);
          yield next.value;
          next = await events.next();
        }
        const step = next.value;
        attempt = 1;

        if (step.finishReason === "length" && step.toolCalls.length === 0) continue;

        const finished: AgentEvent = { type: "step", messages: step.messages, usage: step.usage };
        progress = advance(progress, finished);
        yield finished;

        if (step.toolCalls.length === 0) {
          yield { type: "finished" };
          return;
        }
      } catch (error) {
        runSignal.throwIfAborted();
        const { isRetryable, retryAfterMs, ...failure } = classifyFailure(error);
        if (!isRetryable || attempt >= attempts) {
          yield { type: "failed", failure };
          return;
        }
        const delayMs = retryAfterMs ?? backoff(retryDelayMs, attempt);
        attempt += 1;
        yield { type: "retrying", attempt, delayMs, failure };
        await delay(delayMs, undefined, { signal: runSignal });
      }
    }
  } catch (error) {
    if (!runSignal.aborted) throw error;
    yield { type: "cancelled" };
  } finally {
    run.abort();
  }
}

interface StepInput extends Pick<AgentLimits, "modelSilenceMs" | "toolMs"> {
  history: ModelMessage[];
  progress: ReplyProgress;
  userId: string | undefined;
  timeZone: string | undefined;
  memoryContext: string | undefined;
  memoryAccess: MemoryAccess | undefined;
  signal: AbortSignal;
}

interface StepResult {
  finishReason: FinishReason;
  toolCalls: TypedToolCall<typeof agentTools>[];
  messages: ModelMessage[];
  usage: LanguageModelUsage;
}

/** One answer from the model, and the tools it asks for. */
async function* streamStep({
  history,
  progress: { steps, text: textBefore },
  userId,
  timeZone,
  memoryContext,
  memoryAccess,
  signal,
  modelSilenceMs,
  toolMs,
}: StepInput): AsyncGenerator<AgentEvent, StepResult, undefined> {
  const textToContinue = withoutLastWord(textBefore);
  const webAccess = createWebAccess(userId, steps);
  const resolvedMemoryAccess: MemoryAccess = memoryAccess ?? unavailableMemoryAccess(userId, timeZone);
  const result = streamText({
    model: resolveModel(),
    instructions: instructionsOn(new Date(), { timeZone, memoryContext }),
    messages: [
      ...history,
      ...steps,
      ...(textToContinue
        ? [
            { role: "assistant" as const, content: textToContinue },
            { role: "user" as const, content: CONTINUE_INSTRUCTION },
          ]
        : []),
    ],
    tools: agentTools,
    toolsContext: {
      searchWeb: webAccess,
      readWebPages: webAccess,
      remember: resolvedMemoryAccess,
      search_memory: resolvedMemoryAccess,
      forget: resolvedMemoryAccess,
      update_reminder: resolvedMemoryAccess,
    },
    abortSignal: signal,
    // Tries are counted in `runAgent`, which can also go on from a half-written answer.
    maxRetries: 0,
    timeout: { firstChunkMs: modelSilenceMs, chunkMs: modelSilenceMs, toolMs },
    onError: () => {},
  });

  let text = textBefore;
  let hasStarted = false;

  function* write(delta: string): Generator<AgentEvent> {
    // Models start with stray line breaks, and a continued text already ends with its own space.
    const added = hasStarted ? delta : delta.trimStart();
    if (!added) return;
    const isRewinding = !hasStarted && textToContinue !== textBefore;
    hasStarted = true;
    text = (isRewinding ? textToContinue : text) + added;
    yield isRewinding ? { type: "rewind", text } : { type: "text", text: added };
  }

  for await (const part of result.stream) {
    signal.throwIfAborted();

    switch (part.type) {
      case "text-delta":
        yield* write(part.text);
        break;
      case "tool-call":
        yield { type: "tool-call", callId: part.toolCallId, tool: part.toolName, input: part.input };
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
      case "abort":
        throw new AgentError("unavailable", `The model was silent for ${modelSilenceMs} ms`);
      case "error":
        throw part.error;
    }
  }
  signal.throwIfAborted();

  const [finishReason, rawFinishReason, toolCalls, messages, usage] = await Promise.all([
    result.finishReason,
    result.rawFinishReason,
    result.toolCalls,
    result.responseMessages,
    result.usage,
  ]);

  if (finishReason === "content-filter") {
    throw new AgentError("refused", "The provider blocked the answer", { isRetryable: false });
  }
  if (finishReason === "error" || rawFinishReason === undefined) {
    throw new AgentError("unavailable", "The model stopped before it finished its answer");
  }
  const hasSpoken = text !== "" || steps.some((message) => textOf(message) !== "");
  const hasStalled = finishReason === "length" && !hasStarted;
  if (toolCalls.length === 0 && (!hasSpoken || hasStalled)) {
    throw new AgentError("empty", `The model wrote nothing (${finishReason})`);
  }

  return { finishReason, toolCalls, messages: toStepMessages(messages, text), usage };
}

/** The messages of a step, with the text exactly as it was sent, and no oversized tool output. */
function toStepMessages(messages: ModelMessage[], text: string): ModelMessage[] {
  const answerIndex = messages.findIndex(({ role }) => role === "assistant");
  const answer = messages[answerIndex] as AssistantModelMessage | undefined;
  const written: AssistantContent = text ? [{ type: "text", text }] : [];
  const parts = typeof answer?.content === "string" ? [] : (answer?.content ?? []);
  const content = [
    ...parts.filter(({ type }) => type === "reasoning"),
    ...written,
    ...parts.filter(({ type }) => type !== "reasoning" && type !== "text"),
  ];
  const step: ModelMessage[] = [
    ...(content.length > 0 ? [{ ...answer, role: "assistant" as const, content }] : []),
    ...messages.filter((_message, index) => index !== answerIndex),
  ];

  return shortenToolResults(step, MAX_TOOL_OUTPUT);
}

/** Doubles each time, with up to half taken off at random so that runs do not all retry at once. */
function backoff(firstDelayMs: number, attempt: number): number {
  return firstDelayMs * 2 ** (attempt - 1) * (1 - Math.random() / 2);
}

function unavailableMemoryAccess(userId: string | undefined, timeZone: string | undefined): MemoryAccess {
  const unavailable = async () => ({ error: "Memory is not available in this session." });
  return {
    userId: userId ?? "",
    timezone: timeZone ?? "Asia/Kolkata",
    remember: unavailable,
    searchMemory: unavailable,
    forget: unavailable,
    updateReminder: unavailable,
  };
}
