import { tool } from "ai";
import { Temporal } from "temporal-polyfill";
import { z } from "zod";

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
