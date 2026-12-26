import type { ToolSet } from "ai";

import { getCurrentTime, placeOf } from "./get-current-time.ts";
import { readWebPages, sitesOf } from "./read-web-pages.ts";
import { queryOf, searchWeb } from "./search-web.ts";

export const agentTools = {
  getCurrentTime,
  searchWeb,
  readWebPages,
} satisfies ToolSet;

/**
 * What each tool call is about, in a few words that the user may see. Leave out anything private: the
 * rest of a call never leaves the server.
 */
const SUBJECTS: Record<keyof typeof agentTools, (input: Record<string, unknown>) => string | null> = {
  getCurrentTime: placeOf,
  searchWeb: queryOf,
  readWebPages: sitesOf,
};

/** The input is what the model wrote, so it can be anything. */
export function subjectOf(tool: string, input: unknown): string | null {
  if (!Object.hasOwn(SUBJECTS, tool) || typeof input !== "object" || input === null) return null;
  return SUBJECTS[tool as keyof typeof SUBJECTS](input as Record<string, unknown>);
}
