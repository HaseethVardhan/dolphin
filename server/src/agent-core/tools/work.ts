import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { toBrief } from "./known-addresses.ts";

/** Each part keeps a model busy, and the provider limits how much we may ask of it. */
const MOST_PARTS = 4;
/** Dolphin can take on this much for one user at the same time. */
export const MOST_JOBS = 5;
/** It stands on one line of a phone. */
const LONGEST_TITLE = 48;

export interface NewJob {
  title: string;
  parts: { title: string; brief: string }[];
}

/** Where Dolphin hands over longer work. Every error it throws tells the model what to do. */
export type WorkDesk = {
  /** What is under way right now, in words for the model. */
  describe: () => Promise<string>;
  start: (jobs: NewJob[]) => Promise<void>;
  /** Stops one job, or all of them. Returns the titles of those that were still under way. */
  stop: (id?: string) => Promise<string[]>;
};

const workDeskSchema = z.custom<WorkDesk>();

const jobSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .describe(
      "What you are doing for this one, in the language of the user, starting with the doing and with at most 4 words, such as: Researching internships",
    ),
  parts: z
    .array(
      z.object({
        title: z.string().trim().min(1).describe("The part in a few words."),
        brief: z
          .string()
          .trim()
          .min(1)
          .describe(
            "All that is known to whoever does this part, who cannot see the chat. Say what to find out, every limit and wish the user gave, such as place, dates, budget and how many, and what the other parts take care of.",
          ),
      }),
    )
    .min(1)
    .max(MOST_PARTS)
    .describe("Questions about this one thing that can be answered without each other. Use one for a single question."),
});

export const startWork = tool({
  description: [
    "Start longer work that goes on while the user chats with you: research, comparisons, or plans that need a look at several sources.",
    "Everything is worked on at the same time. You bring each result later, in a message of its own.",
  ].join(" "),
  inputSchema: z.object({
    jobs: z
      .array(jobSchema)
      .min(1)
      .max(MOST_JOBS)
      .describe(
        "One for each separate thing the user now asks for, because each gets its own answer. Internships, phones and treks are three jobs. What belongs together in one plan or one decision is one job, with parts: a trip is always one job, whose parts are its flights, hotel and food, and so are courses and the plan made from them. Leave out what is under way already.",
      ),
  }),
  contextSchema: workDeskSchema,
  execute: async ({ jobs }, { context: desk, messages }) => {
    // An address in a brief counts as given by the user, so the model must not make one up.
    const checked = toBrief(messages);
    await desk.start(
      jobs.map(({ title, parts }) => ({
        title: shorten(checked(title), LONGEST_TITLE),
        parts: parts.map(({ title, brief }) => ({ title: checked(title), brief: checked(brief) })),
      })),
    );
    return { status: "started" };
  },
});

export const stopWork = tool({
  description:
    "Stop work that is under way, when the user no longer wants it or wants it done in another way. To change it, stop it and start it again with the change.",
  inputSchema: z.object({
    id: z.string().optional().describe("The id of the work. Leave it out to stop all of it."),
  }),
  contextSchema: workDeskSchema,
  execute: async ({ id }, { context: desk }) => {
    const stopped = await desk.stop(id);
    return stopped.length > 0
      ? { stopped }
      : { stopped, note: "Nothing like that was under way. It may be done already." };
  },
});
