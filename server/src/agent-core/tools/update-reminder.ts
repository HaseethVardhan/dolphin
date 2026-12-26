import { tool } from "ai";
import { z } from "zod";

import { memoryAccessSchema } from "./memory-access.ts";

export function updateReminderSubjectOf({ action }: { action?: unknown }): string | null {
  if (typeof action !== "string") return null;
  const labels: Record<string, string> = {
    complete: "marking done",
    cancel: "cancelling",
    approve: "approving",
    reschedule: "moving",
  };
  return labels[action] ?? null;
}

export const updateReminder = tool({
  description: "Complete, cancel, approve, or reschedule an existing reminder or task.",
  inputSchema: z.object({
    id: z.string().uuid().describe("The reminder's memory ID."),
    action: z.enum(["complete", "cancel", "approve", "reschedule"]),
    dueAt: z
      .string()
      .optional()
      .describe("New ISO-8601 timestamp with timezone offset when rescheduling."),
    repeatRule: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe("Optional updated RFC 5545 RRULE when rescheduling."),
  }),
  contextSchema: memoryAccessSchema,
  execute: async (input, { context }) => context.updateReminder(input),
});
