import { tool } from "ai";
import { z } from "zod";

import { memoryAccessSchema } from "./memory-access.ts";

export function searchMemorySubjectOf({ query }: { query?: unknown }): string | null {
  if (typeof query !== "string") return null;
  const trimmed = query.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  return trimmed.length <= 50 ? trimmed : `${trimmed.slice(0, 50).replace(/\s+\S*$/, "")}…`;
}

export const searchMemory = tool({
  description: [
    "Search the user's saved memories by meaning or date.",
    "Use this whenever the user asks about past conversations, trips, decisions, preferences, facts, or topics not shown in your pinned user profile or recent chat messages.",
    "Optionally filter by `type` (semantic, episodic, procedural, prospective) or date range (`fromDate`/`toDate` as ISO dates, great for questions like 'last week').",
    "If the first search misses (for example across languages like Hindi/Telugu/English), try searching again with other words.",
  ].join(" "),
  inputSchema: z.object({
    query: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .describe("What to search for, in the user's language or alternate keywords."),
    type: z.enum(["semantic", "episodic", "procedural", "prospective"]).optional(),
    fromDate: z
      .string()
      .optional()
      .describe("Optional ISO start date/timestamp filter (e.g. 2026-12-19)."),
    toDate: z
      .string()
      .optional()
      .describe("Optional ISO end date/timestamp filter (e.g. 2026-12-26)."),
  }),
  contextSchema: memoryAccessSchema,
  execute: async (input, { context }) => context.searchMemory(input),
});
