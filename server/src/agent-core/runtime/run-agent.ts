import { setTimeout as delay } from "node:timers/promises";

import {
  type AssistantContent,
  type AssistantModelMessage,
  type FinishReason,
  type LanguageModelUsage,
  mapToolResults,
  type ModelMessage,
  streamText,
  type TypedToolCall,
} from "ai";

import { resolveModel } from "../providers/resolve-model.ts";
import { agentTools } from "../tools/index.ts";
import { CONTINUE_INSTRUCTION, withoutLastWord } from "./continuation.ts";
import { AgentError, classifyFailure, errorMessage } from "./failure.ts";
import { advance } from "./progress.ts";
import type { AgentEvent, AgentInput, AgentLimits, ReplyProgress } from "./types.ts";

const INSTRUCTIONS = [
  "You are Dolphin, a personal assistant for everyday life and work.",
  "Reply in the language or mix of languages the user uses, and in the same script: when they write Hindi in English letters, you do too.",
  "Keep replies short and easy to read on a phone.",
  "Use your tools for facts you cannot know, such as the current time.",
  "You and the user share one ongoing chat. You see its recent messages, but not the oldest ones once it grows long. If they mention something you cannot see, say so and ask.",
  "You cannot yet read or send email or messages, use a calendar, set reminders, search the web or open files.",
  "Never say you did any of these. Say you cannot do it yet and offer what you can do, such as writing the text.",
].join(" ");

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
        const events = streamStep({ history, progress, signal: runSignal, ...timeouts });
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
  signal,
  modelSilenceMs,
  toolMs,
}: StepInput): AsyncGenerator<AgentEvent, StepResult, undefined> {
  const textToContinue = withoutLastWord(textBefore);
  const result = streamText({
    model: resolveModel(),
    instructions: INSTRUCTIONS,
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

export function textOf({ role, content }: ModelMessage): string {
  if (role !== "assistant") return "";
  if (typeof content === "string") return content;
  return content.map((part) => (part.type === "text" ? part.text : "")).join("");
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

  return mapToolResults(step, ({ output }) => {
    if (output.type !== "text" && output.type !== "json") return undefined;
    const value = output.type === "text" ? output.value : JSON.stringify(output.value);
    if (value.length <= MAX_TOOL_OUTPUT) return undefined;
    return { type: "text", value: `${value.slice(0, MAX_TOOL_OUTPUT)}\n[The rest was cut off.]` };
  });
}

/** Doubles each time, with up to half taken off at random so that runs do not all retry at once. */
function backoff(firstDelayMs: number, attempt: number): number {
  return firstDelayMs * 2 ** (attempt - 1) * (1 - Math.random() / 2);
}
