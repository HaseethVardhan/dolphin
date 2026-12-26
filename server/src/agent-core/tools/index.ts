import type { ToolSet } from "ai";

import { getCurrentTime, placeOf } from "./get-current-time.ts";
import { readWebPages, sitesOf } from "./read-web-pages.ts";
import { queryOf, searchWeb } from "./search-web.ts";
import { startWork, stopWork } from "./work.ts";

export const agentTools = {
  getCurrentTime,
  searchWeb,
  readWebPages,
  startWork,
  stopWork,
} satisfies ToolSet;

export type ToolName = keyof typeof agentTools;

/** All that a helper may use. None of these changes anything. */
export const READING_TOOLS: ToolName[] = ["getCurrentTime", "searchWeb", "readWebPages"];

/**
 * What each tool call is about, in a few words that the user may see. Leave out anything private: the
 * rest of a call never leaves the server. The user hears of tools that are not here only from what
 * Dolphin says.
 */
const SUBJECTS: Partial<Record<ToolName, (input: Record<string, unknown>) => string | null>> = {
  getCurrentTime: placeOf,
  searchWeb: queryOf,
  readWebPages: sitesOf,
};

/** The input is what the model wrote, so it can be anything. */
export function subjectOf(tool: string, input: unknown): string | null {
  if (!Object.hasOwn(SUBJECTS, tool) || typeof input !== "object" || input === null) return null;
  return SUBJECTS[tool as ToolName]?.(input as Record<string, unknown>) ?? null;
}

export function isHidden(tool: string): boolean {
  return !Object.hasOwn(SUBJECTS, tool);
}
