import { tool } from "ai";
import { Temporal } from "temporal-polyfill";
import { z } from "zod";

/** The place in a time zone's name, such as New York for America/New_York. */
export function placeOf({ timeZone }: { timeZone?: unknown }): string | null {
  if (typeof timeZone !== "string") return null;
  return timeZone.split("/").at(-1)?.replaceAll("_", " ").slice(0, 40) || null;
}

export const getCurrentTime = tool({
  description: "Get the current date, time and weekday in a time zone.",
  inputSchema: z.object({
    timeZone: z
      .string()
      .default("Asia/Kolkata")
      .describe("IANA time zone name, such as Asia/Kolkata or Europe/London."),
  }),
  execute: ({ timeZone }) => {
    const now = Temporal.Now.zonedDateTimeISO(timeZone);
    return {
      dateTime: now.toString({ smallestUnit: "second" }),
      weekday: now.toLocaleString("en", { weekday: "long" }),
    };
  },
});
