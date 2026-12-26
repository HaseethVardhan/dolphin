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

import { takeTurn } from "../providers/pace.ts";
import { resolveModel } from "../providers/resolve-model.ts";
import { agentTools, isHidden, READING_TOOLS, type ToolName } from "../tools/index.ts";
import { withoutUnknownLinks } from "../tools/read-web-pages.ts";
import { createWebAccess } from "../tools/web-access.ts";
import type { WorkDesk } from "../tools/work.ts";
import { CONTINUE_INSTRUCTION, withoutLastWord } from "./continuation.ts";
import { AgentError, classifyFailure, errorMessage } from "./failure.ts";
import { instructionsFor, type PromptRole } from "./instructions.ts";
import { fitToolResults, shortenToolResults, textOf, withoutToolSyntax } from "./messages.ts";
import { advance } from "./progress.ts";
import type { AgentEvent, AgentInput, AgentLimits, ReplyProgress } from "./types.ts";

const DEFAULT_LIMITS: AgentLimits = {
  attempts: 5,
  retryDelayMs: 1_000,
  modelSilenceMs: 90_000,
  toolMs: 60_000,
};
const MAX_TOOL_OUTPUT = 20_000;
/** The model reads at most 128,000 tokens, and needs some of that to think and to answer. */
const FIT = { mostTokens: 96_000, length: 2_000 };
/** No work needs this many. Without an end, a model that is stuck would ask for tools for good. */
const MOST_TOOL_STEPS = 60;
/** Steps with the same calls that show that it goes in circles. */
const SAME_STEPS = 3;
const ALL_TOOLS = Object.keys(agentTools) as ToolName[];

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
  ...input
}: AgentInput): AsyncGenerator<AgentEvent, void, undefined> {
  const { attempts, retryDelayMs, ...timeouts } = { ...DEFAULT_LIMITS, ...limits };
  const run = new AbortController();
  const runSignal = signal ? AbortSignal.any([signal, run.signal]) : run.signal;
  let progress = startingPoint;
  let attempt = 1;

  try {
    while (true) {
      try {
        const handover = handoverOf(progress.steps);
        if (handover === "done") {
          yield { type: "finished" };
          return;
        }
        if (toolCallsIn(progress.steps).length >= MOST_TOOL_STEPS + SAME_STEPS) {
          throw new AgentError("empty", "The model asks for tools without end", { isRetryable: false });
        }
        await takeTurn(input.isBackground ?? false, runSignal);
        const events = streamStep({
          ...input,
          mustAnswer: isStuck(progress.steps),
          history,
          progress,
          ...(handover === "unsaid" && {
            role: "starter",
            desk: undefined,
            history: [whatHasStarted(history, progress.steps)],
            progress: { steps: [], text: progress.text },
          }),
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

        if (step.finishReason === "length") continue;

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

/**
 * Once work is started, the reply is over: left to itself, the model goes on to do that work here.
 * `unsaid` when it still has to tell the user, or to say what else it found out in that step.
 */
function handoverOf(steps: ModelMessage[]): "done" | "unsaid" | null {
  const last = steps.at(-1);
  if (last?.role !== "tool") return null;
  const results = last.content.filter((part) => part.type === "tool-result");
  const hasStarted = results.some(
    ({ toolName, output }) => toolName === "startWork" && !output.type.startsWith("error"),
  );
  if (!hasStarted) return null;
  const hasSpoken = steps.some((message) => textOf(message) !== "");
  return hasSpoken && results.every(({ toolName }) => isHidden(toolName)) ? "done" : "unsaid";
}

/**
 * The same as words. With the calls in front of it, the model starts the work again or does it here, and
 * without its tools it writes calls into its reply.
 */
function whatHasStarted(history: ModelMessage[], steps: ModelMessage[]): ModelMessage {
  const asked = history.filter(({ role }) => role === "user").at(-1)?.content;
  const [started, found] = [[] as unknown[], [] as unknown[]];
  for (const { role, content } of steps.slice(-2)) {
    if (typeof content === "string") continue;
    for (const part of content) {
      if (role === "assistant" && part.type === "tool-call" && part.toolName === "startWork") {
        started.push(part.input);
      }
      if (role === "tool" && part.type === "tool-result" && !isHidden(part.toolName)) {
        found.push({ [part.toolName]: part.output });
      }
    }
  }
  const lines = [
    `The user wrote: ${typeof asked === "string" ? asked : JSON.stringify(asked)}`,
    `You have begun with: ${JSON.stringify(started)}`,
    ...(found.length > 0 ? [`You have found out already: ${JSON.stringify(found)}`] : []),
  ];
  return { role: "user", content: lines.join("\n\n") };
}

/** It then has to answer with what it has. */
function isStuck(steps: ModelMessage[]): boolean {
  const calls = toolCallsIn(steps);
  const latest = calls.slice(-SAME_STEPS);
  const isInCircles = latest.length === SAME_STEPS && new Set(latest).size === 1;
  return isInCircles || calls.length >= MOST_TOOL_STEPS;
}

/** What each step that used tools asked for. */
function toolCallsIn(steps: ModelMessage[]): string[] {
  return steps.flatMap(({ role, content }) => {
    if (role !== "assistant" || typeof content === "string") return [];
    const asked = content.flatMap((part) =>
      part.type === "tool-call" ? [[part.toolName, part.input]] : [],
    );
    return asked.length > 0 ? [JSON.stringify(asked)] : [];
  });
}

interface StepInput
  extends Pick<AgentLimits, "modelSilenceMs" | "toolMs">,
    Pick<AgentInput, "history" | "userId" | "desk" | "wrapUpAt"> {
  /** The starter only says that work has begun. */
  role?: PromptRole;
  /** It has done all that it may, and now has to say something. */
  mustAnswer: boolean;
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
  userId,
  role = "dolphin",
  desk: openDesk,
  mustAnswer,
  wrapUpAt,
  signal,
  modelSilenceMs,
  toolMs,
}: StepInput): AsyncGenerator<AgentEvent, StepResult, undefined> {
  const textToContinue = withoutLastWord(textBefore);
  const desk = openDesk?.();
  const webAccess = createWebAccess(userId, steps, { wrapUpAt, hasDesk: desk !== undefined });
  const result = streamText({
    model: resolveModel(),
    instructions: instructionsFor(role, new Date(), await desk?.describe()),
    messages: [
      ...fitToolResults([...history, ...steps], FIT),
      ...(textToContinue
        ? [
            { role: "assistant" as const, content: textToContinue },
            { role: "user" as const, content: CONTINUE_INSTRUCTION },
          ]
        : []),
    ],
    tools: agentTools,
    // Sarvam goes on calling tools when it has used some before. Without any on offer, it writes the
    // calls into its answer, so it always keeps the one that does no harm.
    activeTools:
      role === "writer" || role === "starter" ? [] : mustAnswer ? ["getCurrentTime"] : desk ? ALL_TOOLS : READING_TOOLS,
    toolsContext: {
      searchWeb: webAccess,
      readWebPages: webAccess,
      // Without a desk these two are not offered.
      startWork: desk as WorkDesk,
      stopWork: desk as WorkDesk,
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
  // The calls were cut off with the answer, and nothing has carried them out.
  if (finishReason === "length" && toolCalls.length > 0) {
    throw new AgentError("unavailable", "The model was cut off while it asked for a tool");
  }
  const written = withoutToolSyntax(text);
  // Everything the writer may link is in what it was given.
  const isWhole = role === "writer" && finishReason !== "length";
  const clean = isWhole ? withoutUnknownLinks(written, history) : written;
  if (clean !== text) {
    text = clean;
    yield { type: "rewind", text };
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
