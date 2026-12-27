import { setTimeout as delay } from "node:timers/promises";

import { Logger } from "@nestjs/common";
import {
  asSchema,
  type AssistantContent,
  type AssistantModelMessage,
  type FinishReason,
  type LanguageModelUsage,
  type ModelMessage,
  streamText,
  type TypedToolCall,
} from "ai";

import { charge, priceOf, TOKENS } from "../providers/costs.ts";
import { noteBusy, type Priority, takeTurn } from "../providers/pace.ts";
import { GOOGLE_MAPS_ENABLED } from "../../connectors/catalog.ts";
import { resolveModel } from "../providers/resolve-model.ts";
import type { CallLine } from "../tools/call.ts";
import { foundIn, type HiddenTools, mustSearch, seeingOnly } from "../tools/find-app-tool.ts";
import {
  agentTools,
  APP_TOOLS_ON_A_CALL,
  CALENDAR_TOOLS,
  DOCS_TOOLS,
  DRIVE_TOOLS,
  GITHUB_TOOLS,
  isHidden,
  isLooking,
  LINE_TOOLS,
  LINKEDIN_TOOLS,
  MAIL_TOOLS,
  MAPS_TOOLS,
  MEMORY_TOOLS,
  READING_TOOLS,
  SHEETS_TOOLS,
  type ToolName,
  USUAL_APP_TOOLS,
  visibleTextOf,
  WORK_TOOLS,
} from "../tools/index.ts";
import { withoutMadeUpLinks, withoutUnknownLinks } from "../tools/known-addresses.ts";
import type { MemoryAccess } from "../tools/memory-access.ts";
import { openCalls, pluginContexts, type Plugins, type ToolOutput } from "../tools/plugins.ts";
import { createWebAccess } from "../tools/web-access.ts";
import type { WorkDesk } from "../tools/work.ts";
import { contextRoom } from "./context-window.ts";
import { withoutLastWord } from "./continuation.ts";
import { AgentError, classifyFailure, errorMessage, isTooLong } from "./failure.ts";
import { guarded, type StepCalls } from "./guard.ts";
import { instructionsFor, type PromptRole } from "./instructions.ts";
import { estimateTokens, fitContext, shortenToolResults, textOf, withoutRepeats, withoutToolSyntax } from "./messages.ts";
import { ANSWER_NOW, CALL_WAS_CUT_OFF, CONTINUE_INSTRUCTION } from "./notes.ts";
import { advance } from "./progress.ts";
import { correctionOf } from "./promise.ts";
import { repairToolCall } from "./repair.ts";
import type { AgentEvent, AgentInput, AgentLimits, ReplyProgress } from "./types.ts";

const logger = new Logger("Model");

const DEFAULT_LIMITS: AgentLimits = {
  attempts: 5,
  retryDelayMs: 1_000,
  busyMs: 60_000,
  modelSilenceMs: 90_000,
  toolMs: 60_000,
  finishAfterMs: 5 * 60_000,
};
const LONGEST_BUSY_WAIT_MS = 15_000;
const MAX_TOOL_OUTPUT = 20_000;
/** When the provider still says it is too much after this many times, it is not the length that is wrong. */
const MOST_HALVINGS = 3;
/**
 * The most tokens in one answer of the model, with its thinking. Without it the provider decides, and one that says the
 * same again and again would go on until the window is full. The smallest plan of Sarvam allows no more than this.
 */
const LONGEST_ANSWER = 4_096;
const LONGEST_ANSWER_ON_A_CALL = 2_048;
/** How often it may go on after that. Nobody reads more on a phone, and they can still say "go on". */
const MOST_CONTINUATIONS = 3;
/** These get all they need in their first message. */
const ROLES_WITHOUT_TOOLS: PromptRole[] = ["writer", "starter", "callStarter", "summarizer", "callSummarizer"];
/** Everything that these may link is in what they were given. */
const ROLES_WITH_KNOWN_LINKS: PromptRole[] = ["writer", "summarizer", "callSummarizer"];
/** After this many steps with tools it has to answer. Without an end, a model that is stuck would ask for tools for good. */
const MOST_TOOL_STEPS = 40;
const MOST_TOOL_STEPS_OF_A_HELPER = 15;
/** Steps with the same calls that show that it goes in circles, and how often a model may still ask for tools after it was told to answer. */
const SAME_STEPS = 3;
/** Each result is something to read, and each call may cost money. */
const MOST_CALLS_IN_A_STEP = 8;
/** Someone is waiting for these, and thinking first takes Sarvam several seconds. */
const ROLES_IN_A_HURRY: PromptRole[] = ["caller", "callStarter", "callSummarizer"];
/** Nobody looks at these, and a reply that waits for a summary goes on without it after a while. */
const ROLES_BEHIND: PromptRole[] = ["summarizer", "callSummarizer"];
/** What only comes once the model has begun to answer, so that it costs something. */
const FROM_THE_MODEL = ["text-delta", "reasoning-delta", "tool-input-start", "tool-call"];
const STOPPED =
  "The reply was stopped while this was under way, so it is not known whether it was done. Look first whether it is there, and never do it a second time without asking the user.";
const NOT_BEGUN = "The reply was stopped before this was done. Nothing has happened.";
const UNKNOWN_USAGE: LanguageModelUsage = {
  inputTokens: undefined,
  inputTokenDetails: { noCacheTokens: undefined, cacheReadTokens: undefined, cacheWriteTokens: undefined },
  outputTokens: undefined,
  outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
  totalTokens: undefined,
};
const OTHER_LETTERS = /(?!\p{Script=Latin})\p{L}/u;
const WITHOUT_THINKING = { llm: { reasoningEffort: "none" } };
/** What only we can put right, for all users at once: the key, or the credit. */
const OUR_TROUBLE = [401, 402, 403];
const TELL_AGAIN_MS = 10 * 60_000;
let toldAt = 0;

/** What went wrong with the last try of a step, so that the next one does not end in the same way. */
interface Trouble {
  isCallCut?: boolean;
  isThinkingTooLong?: boolean;
}

/** The model was cut off while it asked for a tool. The same request again would end in the same way. */
class CutCallError extends AgentError {
  constructor() {
    super("unavailable", "The model was cut off while it asked for a tool");
  }
}

class CutThinkingError extends AgentError {
  constructor() {
    super("empty", "The model wrote nothing (length)");
  }
}

/**
 * Answers the last message of `history`, and runs until the model is done, or wants to do something that the user
 * has to agree to first. Every run ends with one `finished`, `waiting`, `cancelled` or `failed` event. Pass each event to `advance` to keep the progress that
 * another run needs to go on from there.
 */
export async function* runAgent({
  history: firstHistory,
  progress: startingPoint = { steps: [], text: "" },
  signal,
  limits,
  compact,
  ...input
}: AgentInput): AsyncGenerator<AgentEvent, void, undefined> {
  const { role = "dolphin", budget, userId } = input;
  const { attempts, retryDelayMs, busyMs, finishAfterMs, ...timeouts } = {
    ...DEFAULT_LIMITS,
    // On the phone, nobody waits a minute.
    ...(ROLES_IN_A_HURRY.includes(role) && { busyMs: 0 }),
    ...limits,
  };
  const finishAt = input.wrapUpAt?.getTime() ?? Date.now() + finishAfterMs;
  const mostSteps = role === "helper" ? MOST_TOOL_STEPS_OF_A_HELPER : MOST_TOOL_STEPS;
  const priority = priorityOf(role, input.isBackground);
  const run = new AbortController();
  const runSignal = signal ? AbortSignal.any([signal, run.signal]) : run.signal;
  let progress = startingPoint;
  let attempt = 1;
  let busySince: number | null = null;
  let trouble: Trouble = {};
  let continued = 0;
  let isReminded = false;
  let history = firstHistory;
  let canCompact = compact !== undefined;
  let mostTokens = Number.POSITIVE_INFINITY;
  let halvings = 0;
  /** With how many steps it was told to answer. */
  let answersFrom: number | null = null;

  const makeRoom = async () => {
    canCompact = false;
    // Without the summary, the oldest messages are left out.
    history = (await compact?.().catch(() => history)) ?? history;
  };

  try {
    while (true) {
      try {
        const handover = handoverOf(progress.steps, input.line ? textOf : visibleTextOf);
        if (handover === "done") {
          yield { type: "finished" };
          return;
        }
        const steps = toolCallsIn(progress.steps).length;
        if (steps >= mostSteps + SAME_STEPS || (answersFrom !== null && steps >= answersFrom + SAME_STEPS)) {
          throw new AgentError("empty", "The model asks for tools without end", { isRetryable: false });
        }
        if (isStuck(progress.steps, mostSteps) || Date.now() >= finishAt || budget?.isSpent()) answersFrom ??= steps;

        const setup = await setUp({
          ...input,
          messages: [...history, ...progress.steps],
          mustAnswer: answersFrom !== null,
          isLastChance: answersFrom !== null && steps > answersFrom,
          ...(handover === "unsaid" && { role: role === "caller" ? "callStarter" : "starter", desk: undefined }),
        });
        const room = Math.min(contextRoom(setup.overhead), mostTokens);
        if (canCompact && estimateTokens([...history, ...progress.steps]) > room) await makeRoom();

        await takeTurn({ priority, userId }, runSignal);
        const events = streamStep({
          ...input,
          ...setup,
          trouble,
          isFirstTry: attempt === 1,
          isLastPart: continued >= MOST_CONTINUATIONS,
          history,
          progress,
          mostTokens: room,
          ...(handover === "unsaid" && {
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
        [attempt, busySince, trouble] = [1, null, {}];

        if (step.finishReason === "length") {
          continued += 1;
          continue;
        }
        continued = 0;

        const { messages, usage, sentTokens } = step;
        const finished: AgentEvent = { type: "step", messages, usage, sentTokens };
        progress = advance(progress, finished);
        yield finished;
        // It was stopped while its tools were at work.
        runSignal.throwIfAborted();

        if (openCalls(step.messages).length > 0) {
          yield { type: "waiting" };
          return;
        }
        if (step.toolCalls.length === 0) {
          // Without thinking, Sarvam now and then says that it does something and leaves it at that.
          const content = input.line && !isReminded && !isTold(history) ? correctionOf(progress.steps, input.line.cards, String(history.at(-1)?.content)) : null;
          if (content) {
            isReminded = true;
            progress = { ...progress, steps: [...progress.steps, { role: "user", content }] };
            continue;
          }
          yield { type: "finished" };
          return;
        }
      } catch (error) {
        runSignal.throwIfAborted();
        // Tokens can only be estimated, so the provider has the last word on what fits.
        if (isTooLong(error) && canCompact) {
          await makeRoom();
          continue;
        }
        if (isTooLong(error) && halvings < MOST_HALVINGS) {
          halvings += 1;
          mostTokens = Math.min(mostTokens, contextRoom(0), estimateTokens([...history, ...progress.steps])) / 2;
          continue;
        }
        const { isRetryable, retryAfterMs, statusCode, ...failure } = classifyFailure(error);
        tellOwner(statusCode, failure.message);
        const isBusy = failure.reason === "busy";
        busySince = isBusy ? (busySince ?? Date.now()) : null;
        const isStillBusy = busySince !== null && Date.now() - busySince < busyMs;
        if (!isRetryable || (attempt >= attempts && !isStillBusy)) {
          yield { type: "failed", failure };
          return;
        }
        if (error instanceof CutCallError) trouble = { ...trouble, isCallCut: true };
        if (error instanceof CutThinkingError) trouble = { ...trouble, isThinkingTooLong: true };
        const wait = backoff(retryDelayMs, attempt);
        const delayMs = isBusy ? Math.max(retryAfterMs ?? 0, Math.min(wait, LONGEST_BUSY_WAIT_MS)) : (retryAfterMs ?? wait);
        // It is the same limit for everybody.
        if (isBusy) noteBusy(delayMs);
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

function priorityOf(role: PromptRole, isBackground = ROLES_BEHIND.includes(role)): Priority {
  if (isBackground) return "background";
  return role === "caller" ? "call" : "reply";
}

/** Nobody gets an answer until somebody does something about it, and to the users it looks like any other failure. */
function tellOwner(statusCode: number | undefined, message: string): void {
  if (statusCode === undefined || !OUR_TROUBLE.includes(statusCode) || Date.now() - toldAt < TELL_AGAIN_MS) return;
  toldAt = Date.now();
  logger.error(
    `NOBODY GETS AN ANSWER: the model provider says ${statusCode}, "${message}". ${statusCode === 402 ? "The credit is used up. Add some at the provider" : "Look at LLM_API_KEY"}`,
  );
}

/**
 * Once work is started, the reply is over: left to itself, the model goes on to do that work here.
 * `unsaid` when it still has to tell the user, or to say what else it found out in that step. On a call the
 * user hears everything, and in the chat no drafts (`spokenIn`).
 */
function handoverOf(steps: ModelMessage[], spokenIn: typeof textOf): "done" | "unsaid" | null {
  const last = steps.at(-1);
  if (last?.role !== "tool") return null;
  const results = last.content.filter((part) => part.type === "tool-result");
  const hasStarted = results.some(
    ({ toolName, output }) => toolName === "startWork" && !output.type.startsWith("error"),
  );
  if (!hasStarted) return null;
  const hasSpoken = steps.some((message) => spokenIn(message) !== "");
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

/** On a call, whether we told Dolphin that something has happened, and nobody asked it to do anything. */
function isTold(history: ModelMessage[]): boolean {
  const last = history.at(-1)?.content;
  return typeof last === "string" && last.startsWith("[");
}

/** It then has to answer with what it has. */
function isStuck(steps: ModelMessage[], mostSteps: number): boolean {
  const calls = toolCallsIn(steps);
  const latest = calls.slice(-SAME_STEPS);
  const isInCircles = latest.length === SAME_STEPS && new Set(latest).size === 1;
  return isInCircles || calls.length >= mostSteps;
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

interface SetupInput
  extends Pick<
    AgentInput,
    | "desk"
    | "line"
    | "style"
    | "timeZone"
    | "memoryContext"
    | "memoryAccess"
    | "mail"
    | "calendar"
    | "drive"
    | "docs"
    | "sheets"
    | "maps"
    | "github"
    | "linkedin"
  > {
  /** What was said and done so far. A tool that was found there is offered again. */
  messages: ModelMessage[];
  /** The starter only says that work has begun. */
  role?: PromptRole;
  /** It has done all that it may, and now has to say something. */
  mustAnswer: boolean;
  /** It was told so, and has asked for a tool all the same. */
  isLastChance: boolean;
}

/** What stands before the chat in a request. */
interface Setup {
  role: PromptRole;
  desk: WorkDesk | undefined;
  instructions: string;
  /** What it may use. */
  activeTools: ToolName[];
  /** What it is told of, when that is less. */
  seenTools: ToolName[] | null;
  hiddenTools: HiddenTools;
  mustAnswer: boolean;
  /** What all of this takes of the window. */
  overhead: number;
}

async function setUp({ desk: openDesk, messages, ...input }: SetupInput): Promise<Setup> {
  const { role = "dolphin", line, style, timeZone, memoryContext, memoryAccess, mustAnswer, isLastChance } = input;
  const { mail, calendar, drive, docs, sheets, maps, github, linkedin } = input;
  const desk = openDesk?.();
  const apps = role === "dolphin" || role === "caller" ? appToolsFor(role, input) : [];
  const isSearching = mustSearch(apps);
  const activeTools = ((): ToolName[] => {
    if (ROLES_WITHOUT_TOOLS.includes(role) || isLastChance) return [];
    // Sarvam goes on calling tools when it has used some before. Without any on offer, it writes the
    // calls into its answer, so it keeps the one that does no harm.
    if (mustAnswer) return ["getCurrentTime"];
    // Only Dolphin itself may change anything. A helper reads web pages, so it must not get to the user's memory.
    if (role === "helper") return READING_TOOLS;
    return [
      ...READING_TOOLS,
      ...(desk ? WORK_TOOLS : []),
      ...(memoryAccess ? MEMORY_TOOLS : []),
      ...(isSearching ? ["findAppTool" as const] : []),
      ...apps,
      ...(line ? LINE_TOOLS.filter((name) => name !== "dropCard" || line.cards.isWaiting) : []),
    ];
  })();
  const instructions = instructionsFor(role, new Date(), {
    underWay: await desk?.describe(),
    memory: memoryAccess && (memoryContext ?? ""),
    timeZone,
    mailAccount: mail?.account,
    calendarAccount: calendar?.account,
    driveAccount: drive?.account,
    docsAccount: docs?.account,
    sheetsAccount: sheets?.account,
    mapsAccount: maps?.account,
    githubAccount: github?.account,
    linkedinAccount: linkedin?.account,
    isSearching,
    style,
  });
  const isSeen = (name: ToolName) => !apps.includes(name) || USUAL_APP_TOOLS.includes(name);
  const found = isSearching ? foundIn(messages).filter((name): name is ToolName => !isSeen(name as ToolName) && activeTools.includes(name as ToolName)) : [];
  const seenTools = isSearching ? [...activeTools.filter(isSeen), ...found] : null;
  const hiddenTools = { tools: apps.filter((name) => !isSeen(name)).map((name) => ({ name, description: agentTools[name].description as string })) };
  const sizes = await Promise.all((seenTools ?? activeTools).map(sizeOf));
  const overhead = sizes.reduce((sum, size) => sum + size, Math.ceil(Buffer.byteLength(instructions) / 4));
  return { role, desk, instructions, activeTools, seenTools, hiddenTools, mustAnswer, overhead };
}

/** Of the apps that are connected. */
function appToolsFor(role: PromptRole, { mail, calendar, drive, docs, sheets, maps, github, linkedin }: Plugins): ToolName[] {
  const apps: ToolName[] = [
    ...(mail ? MAIL_TOOLS : []),
    ...(calendar ? CALENDAR_TOOLS : []),
    ...(drive ? DRIVE_TOOLS : []),
    ...(docs ? DOCS_TOOLS : []),
    ...(sheets ? SHEETS_TOOLS : []),
    ...(GOOGLE_MAPS_ENABLED && maps ? MAPS_TOOLS : []),
    ...(github ? GITHUB_TOOLS : []),
    ...(linkedin ? LINKEDIN_TOOLS : []),
  ];
  return role === "caller" ? apps.filter((name) => APP_TOOLS_ON_A_CALL.includes(name)) : apps;
}

const sizes = new Map<ToolName, number>();

/** The tokens that the definition of a tool takes, by the count of Sarvam: one for every 4 bytes. It never changes. */
async function sizeOf(name: ToolName): Promise<number> {
  const known = sizes.get(name);
  if (known !== undefined) return known;
  const { description, inputSchema } = agentTools[name];
  const parameters = await asSchema(inputSchema as Parameters<typeof asSchema>[0]).jsonSchema;
  const size = Math.ceil(Buffer.byteLength(JSON.stringify({ type: "function", function: { name, description, parameters } })) / 4);
  sizes.set(name, size);
  return size;
}

interface StepInput
  extends Setup,
    Pick<AgentLimits, "modelSilenceMs" | "toolMs">,
    Pick<
      AgentInput,
      | "history"
      | "userId"
      | "line"
      | "style"
      | "wrapUpAt"
      | "budget"
      | "memoryContext"
      | "memoryAccess"
      | "mail"
      | "calendar"
      | "drive"
      | "docs"
      | "sheets"
      | "maps"
      | "github"
      | "linkedin"
      | "needsApproval"
    > {
  trouble: Trouble;
  isFirstTry: boolean;
  /** It may not go on after this, also when it is cut off. */
  isLastPart: boolean;
  progress: ReplyProgress;
  /** How much of the chat and of what the tools found is sent. */
  mostTokens: number;
  signal: AbortSignal;
}

interface StepResult {
  finishReason: FinishReason;
  toolCalls: TypedToolCall<typeof agentTools>[];
  messages: ModelMessage[];
  usage: LanguageModelUsage;
  sentTokens: number;
}

/** One answer from the model, and the tools it asks for. */
async function* streamStep({
  history,
  progress: { steps, text: textBefore },
  role,
  desk,
  instructions,
  activeTools,
  seenTools,
  hiddenTools,
  mustAnswer,
  overhead,
  trouble,
  userId,
  line,
  style,
  isFirstTry,
  isLastPart,
  memoryContext,
  memoryAccess,
  mail,
  calendar,
  drive,
  docs,
  sheets,
  maps,
  github,
  linkedin,
  needsApproval,
  wrapUpAt,
  budget,
  mostTokens,
  signal,
  modelSilenceMs,
  toolMs,
}: StepInput): AsyncGenerator<AgentEvent, StepResult, undefined> {
  const textToContinue = withoutLastWord(textBefore);
  const notes = [
    ...(textToContinue ? [CONTINUE_INSTRUCTION] : []),
    ...(trouble.isCallCut ? [CALL_WAS_CUT_OFF] : []),
    ...(mustAnswer && !textToContinue && !ROLES_WITHOUT_TOOLS.includes(role) ? [ANSWER_NOW] : []),
  ];
  const messages = fitContext(
    style?.language === "English" && isFirstTry ? askForEnglish(history) : history,
    [
      ...steps,
      ...(textToContinue ? [{ role: "assistant" as const, content: textToContinue }] : []),
      ...(notes.length > 0 ? [{ role: "user" as const, content: notes.join("\n\n") }] : []),
    ],
    mostTokens,
  );
  const sentTokens = overhead + estimateTokens(messages);
  const webAccess = createWebAccess(userId, steps, { wrapUpAt, budget, hasDesk: desk !== undefined, hasBrief: role === "helper" });
  const calls: StepCalls = { asked: [], begun: new Set(), refused: new Set() };
  const isInAHurry = ROLES_IN_A_HURRY.includes(role);
  const result = streamText({
    model: seenTools ? seeingOnly(resolveModel(), seenTools) : resolveModel(),
    instructions,
    messages,
    tools: guarded(agentTools, calls),
    activeTools,
    toolsContext: {
      searchWeb: webAccess,
      readWebPages: webAccess,
      // Without a desk these two are not offered.
      startWork: desk as WorkDesk,
      stopWork: desk as WorkDesk,
      // Nor these three without a call.
      sendToChat: line as CallLine,
      dropCard: line as CallLine,
      endCall: line as CallLine,
      // Without memory these four are not offered either.
      remember: memoryAccess as MemoryAccess,
      search_memory: memoryAccess as MemoryAccess,
      forget: memoryAccess as MemoryAccess,
      update_reminder: memoryAccess as MemoryAccess,
      findAppTool: hiddenTools,
      // Nor those of an app that is not connected.
      ...pluginContexts({ mail, calendar, drive, docs, sheets, maps, github, linkedin }),
    },
    repairToolCall,
    // One that has to wait is not carried out here. `runAgent` then ends with `waiting`.
    toolApproval: async ({ toolCall: { toolCallId: callId, toolName: tool, input } }) => {
      const isOneTooMany = calls.asked.length >= MOST_CALLS_IN_A_STEP;
      calls.asked.push(callId);
      if (isOneTooMany) calls.refused.add(callId);
      return !isOneTooMany && (await needsApproval?.({ callId, tool, input })) ? "user-approval" : undefined;
    },
    ...((isInAHurry || trouble.isThinkingTooLong) && { providerOptions: WITHOUT_THINKING }),
    maxOutputTokens: isInAHurry ? LONGEST_ANSWER_ON_A_CALL : LONGEST_ANSWER,
    abortSignal: signal,
    // Tries are counted in `runAgent`, which can also go on from a half-written answer.
    maxRetries: 0,
    timeout: { firstChunkMs: modelSilenceMs, chunkMs: modelSilenceMs, toolMs },
    onError: () => {},
  });

  let text = textBefore;
  let hasStarted = false;
  let isAnswering = false;
  let isCharged = false;
  const made: { callId: string; tool: string; input: unknown }[] = [];
  const outputs = new Map<string, ToolOutput>();

  function* write(delta: string): Generator<AgentEvent> {
    // Models start with stray line breaks, and a continued text already ends with its own space.
    const added = hasStarted ? delta : delta.trimStart();
    if (!added) return;
    const isRewinding = !hasStarted && textToContinue !== textBefore;
    hasStarted = true;
    text = (isRewinding ? textToContinue : text) + added;
    yield isRewinding ? { type: "rewind", text } : { type: "text", text: added };
  }

  try {
    for await (const part of result.stream) {
      signal.throwIfAborted();
      isAnswering ||= FROM_THE_MODEL.includes(part.type);

      switch (part.type) {
        case "text-delta":
          yield* write(part.text);
          break;
        case "tool-call": {
          const call = { callId: part.toolCallId, tool: part.toolName, input: part.input };
          made.push(call);
          yield { type: "tool-call", ...call };
          break;
        }
        case "tool-result": {
          const { toolCallId: callId, toolName: tool, output } = part;
          outputs.set(callId, { type: "json", value: JSON.parse(JSON.stringify(output ?? null)) });
          yield { type: "tool-result", callId, tool, output };
          break;
        }
        case "tool-error": {
          const { toolCallId: callId, toolName: tool } = part;
          const message = errorMessage(part.error);
          outputs.set(callId, { type: "error-text", value: message });
          yield { type: "tool-error", callId, tool, message };
          break;
        }
        case "tool-approval-request":
          yield { type: "tool-held", callId: part.toolCall.toolCallId };
          break;
        case "abort":
          throw new AgentError("unavailable", `The model was silent for ${modelSilenceMs} ms`);
        case "error":
          throw part.error;
      }
    }
    signal.throwIfAborted();

    const [finishReason, rawFinishReason, toolCalls, answer, usage] = await Promise.all([
      result.finishReason,
      result.rawFinishReason,
      result.toolCalls,
      result.responseMessages,
      result.usage,
    ]);
    if (usage.inputTokens !== undefined) {
      charge(userId, { cost: priceOf(usage) });
      isCharged = true;
    }

    if (finishReason === "content-filter") {
      throw new AgentError("refused", "The provider blocked the answer", { isRetryable: false });
    }
    if (finishReason === "error" || rawFinishReason === undefined) {
      throw new AgentError("unavailable", "The model stopped before it finished its answer");
    }
    // The calls were cut off with the answer, and nothing has carried them out. The same for a reason that nobody knows.
    if (toolCalls.length > 0 && (finishReason === "length" || finishReason === "other")) throw new CutCallError();
    if (finishReason === "length" && !hasStarted) throw new CutThinkingError();

    const written = withoutToolSyntax(text);
    const isCut = finishReason === "length";
    const unrepeated = isCut ? withoutRepeats(written) : null;
    // One that only says the same again is done too.
    const isDone = !isCut || isLastPart || unrepeated !== null;
    const clean = isDone ? linked(unrepeated ?? written) : written;
    if (clean !== text) {
      text = clean;
      yield { type: "rewind", text };
    }
    const hasSpoken = text !== "" || steps.some((message) => textOf(message) !== "");
    if (toolCalls.length === 0 && !hasSpoken) throw new AgentError("empty", `The model wrote nothing (${finishReason})`);

    return {
      finishReason: isCut && isDone ? "stop" : finishReason,
      toolCalls,
      messages: toStepMessages(answer, text),
      usage,
      sentTokens,
    };
  } catch (error) {
    if (signal.aborted && made.some(({ callId, tool }) => calls.begun.has(callId) && !isLooking(tool))) return stopped();
    throw error;
  } finally {
    // Whoever stops an answer is not told what it has used, and pays for it all the same.
    if (isAnswering && !isCharged) {
      const said = Buffer.byteLength(text.slice(textBefore.length)) / 4;
      charge(userId, { cost: sentTokens * TOKENS.chat.cached + said * TOKENS.chat.out });
    }
  }

  function linked(whole: string): string {
    if (ROLES_WITH_KNOWN_LINKS.includes(role)) return withoutUnknownLinks(whole, history);
    if (role !== "dolphin") return whole;
    // What it always knows of the user stands in its instructions, and may be a link.
    return withoutMadeUpLinks(whole, [{ role: "user", content: memoryContext ?? "" }, ...history, ...steps]);
  }

  /**
   * The step as far as it got, when it was stopped while something may have been changed. Without it the next run would
   * know nothing of that, and do it a second time.
   */
  function stopped(): StepResult {
    const content: AssistantContent = [
      ...(text ? [{ type: "text" as const, text }] : []),
      ...made.map(({ callId, tool, input }) => ({ type: "tool-call" as const, toolCallId: callId, toolName: tool, input })),
    ];
    const results = made.map(({ callId, tool }) => ({
      type: "tool-result" as const,
      toolCallId: callId,
      toolName: tool,
      output: outputs.get(callId) ?? { type: "error-text" as const, value: calls.begun.has(callId) ? STOPPED : NOT_BEGUN },
    }));
    const messages = shortenToolResults([{ role: "assistant", content }, { role: "tool", content: results }], MAX_TOOL_OUTPUT);
    return { finishReason: "other", toolCalls: [], messages, usage: UNKNOWN_USAGE, sentTokens };
  }
}

/**
 * Says next to the last words of the user that they speak English now. In the instructions alone that loses
 * against what was said before: after some Hindi, Sarvam answered English in Hindi every time. It is only there
 * when the language changes, because with it the model has more trouble calling its tools.
 */
function askForEnglish(history: ModelMessage[]): ModelMessage[] {
  const last = history.at(-1);
  const answer = history.filter(({ role }) => role === "assistant").at(-1);
  if (last?.role !== "user" || typeof last.content !== "string") return history;
  if (!OTHER_LETTERS.test(last.content + (answer ? textOf(answer) : ""))) return history;
  const content = `${last.content}\n\n[I speak English now, so answer only in English.]`;
  return [...history.slice(0, -1), { ...last, content }];
}

/**
 * The messages of a step, with the text exactly as it was sent, and no oversized tool output. A call that waits
 * for the user is one without a result, so what the SDK adds to say the same is left out.
 */
function toStepMessages(messages: ModelMessage[], text: string): ModelMessage[] {
  const answerIndex = messages.findIndex(({ role }) => role === "assistant");
  const answer = messages[answerIndex] as AssistantModelMessage | undefined;
  const written: AssistantContent = text ? [{ type: "text", text }] : [];
  const parts = typeof answer?.content === "string" ? [] : (answer?.content ?? []);
  const content = [
    ...parts.filter(({ type }) => type === "reasoning"),
    ...written,
    ...parts.filter(({ type }) => type !== "reasoning" && type !== "text" && type !== "tool-approval-request"),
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
