import { asSchema, type ModelMessage, type ToolResultPart } from "ai";

import { errorMessage } from "../runtime/failure.ts";
import { shortenToolResults } from "../runtime/messages.ts";
import type { AgentInput } from "../runtime/types.ts";
import type { CalendarAccess } from "./calendar-access.ts";
import type { DocsAccess } from "./docs-access.ts";
import type { DriveAccess } from "./drive-access.ts";
import type { GithubAccess } from "./github-access.ts";
import {
  agentTools,
  CALENDAR_TOOLS,
  DOCS_TOOLS,
  DRIVE_TOOLS,
  GITHUB_TOOLS,
  LINKEDIN_TOOLS,
  MAIL_TOOLS,
  MAPS_TOOLS,
  SHEETS_TOOLS,
} from "./index.ts";
import type { LinkedinAccess } from "./linkedin-access.ts";
import type { MailAccess } from "./mail-access.ts";
import type { MapsAccess } from "./maps-access.ts";
import type { SheetsAccess } from "./sheets-access.ts";

/** What Dolphin can use of the user's other apps, for one reply. Only those that are connected are there. */
export type Plugins = Pick<
  AgentInput,
  "mail" | "calendar" | "drive" | "docs" | "sheets" | "maps" | "github" | "linkedin"
>;

/** A tool that the model wants to use, and what for. */
export interface ToolCall {
  callId: string;
  tool: string;
  input: unknown;
}

/** One without a result. Some models give every call the same id, so `step` says which message of the steps it is in. */
export interface OpenCall extends ToolCall {
  step: number;
}

export type ToolOutput = ToolResultPart["output"];

const LONGEST_OUTPUT = 20_000;
const LONGEST_MS = 60_000;

/** What each tool of an app works with. A tool whose app is not connected is not offered, so it never looks. */
export function pluginContexts({ mail, calendar, drive, docs, sheets, maps, github, linkedin }: Plugins) {
  return {
    ...sharedBy(MAIL_TOOLS, mail as MailAccess),
    ...sharedBy(CALENDAR_TOOLS, calendar as CalendarAccess),
    ...sharedBy(DRIVE_TOOLS, drive as DriveAccess),
    ...sharedBy(DOCS_TOOLS, docs as DocsAccess),
    ...sharedBy(SHEETS_TOOLS, sheets as SheetsAccess),
    ...sharedBy(MAPS_TOOLS, maps as MapsAccess),
    ...sharedBy(GITHUB_TOOLS, github as GithubAccess),
    ...sharedBy(LINKEDIN_TOOLS, linkedin as LinkedinAccess),
  };
}

/**
 * Uses a tool of an app outside of a step, once the user has agreed to it. Never throws: what went wrong is
 * for the model, as in a step.
 */
export async function carryOut({ callId, tool, input }: ToolCall, plugins: Plugins): Promise<ToolOutput> {
  const context = pluginContexts(plugins)[tool as keyof ReturnType<typeof pluginContexts>];
  if (!context) return { type: "error-text", value: "This app is no longer connected, so nothing was done." };
  const { inputSchema, execute } = agentTools[tool as keyof ReturnType<typeof pluginContexts>];
  let timer: NodeJS.Timeout | undefined;
  try {
    const run = execute as (input: unknown, options: object) => Promise<unknown>;
    const read = await asSchema(inputSchema as Parameters<typeof asSchema>[0]).validate?.(input);
    if (!read?.success) throw read?.error ?? new Error("The input cannot be read.");
    const work = run(read.value, { toolCallId: callId, messages: [], context });
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(NOBODY_KNOWS)), LONGEST_MS);
    });
    const value = await Promise.race([work, late]);
    return shortened({ type: "json", value: JSON.parse(JSON.stringify(value ?? null)) });
  } catch (error) {
    return shortened({ type: "error-text", value: errorMessage(error) });
  } finally {
    clearTimeout(timer);
  }
}

/** For the model, when something may have been done and may not. */
export const NOBODY_KNOWS =
  "It is not known whether this was done. Do not do it again by yourself. Tell the user to look in the app.";

function shortened(output: ToolOutput): ToolOutput {
  const message: ModelMessage = { role: "tool", content: [{ type: "tool-result", toolCallId: "", toolName: "", output }] };
  const [short] = shortenToolResults([message], LONGEST_OUTPUT);
  const part = short?.role === "tool" ? short.content[0] : undefined;
  return part?.type === "tool-result" ? part.output : output;
}

/** The calls of the last step that have no result yet, because the user has to agree to them first. */
export function openCalls(steps: ModelMessage[]): OpenCall[] {
  const step = steps.map(({ role }) => role).lastIndexOf("assistant");
  const { content } = steps[step] ?? {};
  if (!Array.isArray(content)) return [];
  const answered = resultsOf(steps, step);
  return content.flatMap((part) =>
    part.type === "tool-call" && !answered.has(part.toolCallId)
      ? [{ callId: part.toolCallId, tool: part.toolName, input: part.input, step }]
      : [],
  );
}

/** What came of the calls in one message of the steps, by their ids. */
export function resultsOf(steps: ModelMessage[], step: number): Map<string, ToolOutput> {
  const results = new Map<string, ToolOutput>();
  for (const message of steps.slice(step + 1)) {
    if (message.role !== "tool") break;
    for (const part of message.content) if (part.type === "tool-result") results.set(part.toolCallId, part.output);
  }
  return results;
}

/** The same steps with results for calls that had none. All results of a step stay in one message. */
export function withOutputs(steps: ModelMessage[], outputs: { call: ToolCall; output: ToolOutput }[]): ModelMessage[] {
  if (outputs.length === 0) return steps;
  const results = outputs.map(({ call, output }) => ({
    type: "tool-result" as const,
    toolCallId: call.callId,
    toolName: call.tool,
    output,
  }));
  const last = steps.at(-1);
  return last?.role === "tool"
    ? [...steps.slice(0, -1), { ...last, content: [...last.content, ...results] }]
    : [...steps, { role: "tool", content: results }];
}

function sharedBy<Name extends string, Shared>(tools: readonly Name[], shared: Shared): Record<Name, Shared> {
  return Object.fromEntries(tools.map((name) => [name, shared])) as Record<Name, Shared>;
}
