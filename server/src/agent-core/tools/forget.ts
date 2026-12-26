import { tool } from "ai";
import { z } from "zod";

import { memoryAccessSchema } from "./memory-access.ts";

export function forgetSubjectOf({ query }: { query?: unknown }): string | null {
  if (typeof query !== "string") return null;
  const trimmed = query.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  return trimmed.length <= 50 ? trimmed : `${trimmed.slice(0, 50).replace(/\s+\S*$/, "")}…`;
}

export const forget = tool({
  description: [
    "Permanently delete saved memories (and their older versions) from Postgres, Pinecone, the chat summary, and episodes, and hide their source messages from future AI context (messages stay visible in chat).",
    "Provide `ids` when you know the exact memory IDs, or `query` to find matching memories.",
    "If multiple memories match `query`, this tool returns candidates without deleting so you can ask the user which one to forget.",
  ].join(" "),
  inputSchema: z.object({
    ids: z
      .array(z.string().uuid())
      .optional()
      .describe("Exact memory IDs to permanently delete."),
    query: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .optional()
      .describe("Describe the memory to forget when you don't have exact IDs."),
  }),
  contextSchema: memoryAccessSchema,
  execute: async (input, { context }) => context.forget(input),
});
