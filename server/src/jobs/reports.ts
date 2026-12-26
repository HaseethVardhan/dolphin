import { extractSummary, type ModelMessage } from "ai";

import {
  type AgentInput,
  type ReplyProgress,
  textOf,
  withoutUnknownLinks,
} from "../agent-core/index.ts";

/** What a part found out. */
export interface Report {
  title: string;
  isDone: boolean;
  text: string;
}

/** A helper that takes longer is told to write its report. */
export const WRAP_UP_AFTER_MS = 5 * 60_000;
/** All reports together stay well under what a model can read at once. */
const LONGEST_REPORT = 8_000;
/** What was said last tells the writer what the user cares about, and in which language. */
const EARLIER_MESSAGES = 8;
const LONGEST_MESSAGE = 1_500;

export function briefing(brief: string): ModelMessage[] {
  return [{ role: "user", content: brief }];
}

/** The last thing that was written. What came before it was on the way there. */
export function lastTextOf({ steps, text }: ReplyProgress): string {
  return text || (steps.map(textOf).filter(Boolean).at(-1) ?? "");
}

export function reportOf(brief: string, progress: ReplyProgress): string {
  return withoutUnknownLinks(lastTextOf(progress), [...briefing(brief), ...progress.steps]);
}

/** The first step of an answer. It stays there, so that the answer can be written again. */
export function toReportMessage(title: string, reports: Report[]): ModelMessage {
  const found = {
    work: title,
    reports: reports.map(({ title, isDone, text }) => ({
      about: title,
      ...(!isDone && { problem: "This part could not be finished." }),
      report: text.slice(0, LONGEST_REPORT) || "Nothing was found.",
    })),
  };
  return { role: "user", content: `What was found out:\n${JSON.stringify(found, null, 1)}` };
}

/** The reports that an answer started from. No other reply has a message of the user in its steps. */
export function reportsIn(steps: ModelMessage[]): ModelMessage[] {
  return steps[0]?.role === "user" ? steps.slice(0, 1) : [];
}

/**
 * What the writer needs to write the answer, or to go on with it. Null for a reply without reports,
 * which Dolphin writes. `history` is the chat up to the request. The writer gets it as words: with tool
 * calls in front of it, the model writes some of its own into the answer. It needs no notes of the old chat.
 */
export function toWriterInput(
  history: ModelMessage[],
  { steps, text }: ReplyProgress,
): Pick<AgentInput, "role" | "history" | "progress"> | null {
  const [reports] = reportsIn(steps);
  if (!reports) return null;
  const chat = extractSummary(history).messages.flatMap(({ role, content }) => {
    const said = role === "user" ? content : textOf({ role, content } as ModelMessage);
    const who = role === "user" ? "User" : "Dolphin";
    return typeof said === "string" && said ? [`${who}: ${said.slice(0, LONGEST_MESSAGE)}`] : [];
  });
  return {
    role: "writer",
    history: [
      {
        role: "user",
        content: `The chat:\n${chat.slice(-EARLIER_MESSAGES).join("\n")}\n\n${String(reports.content)}`,
      },
    ],
    progress: { steps: steps.slice(1), text },
  };
}
