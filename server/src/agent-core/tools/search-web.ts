import { tool } from "ai";
import { z } from "zod";

import { searchExa } from "../providers/exa.ts";
import { webAccessSchema } from "./web-access.ts";

const RESULTS = 10;
/** Exa shares this out between the results: more for the ones that say more. */
const CHARACTERS_PER_RESULT = 1_500;
/** We do not know where the user is, and Dolphin is made for India first. */
const COUNTRY = "IN";
const LONGEST_SUBJECT = 60;

/** What was searched for. */
export function queryOf({ query }: { query?: unknown }): string | null {
  if (typeof query !== "string") return null;
  const words = query.trim().replace(/\s+/g, " ");
  if (words.length <= LONGEST_SUBJECT) return words || null;
  return `${words.slice(0, LONGEST_SUBJECT).replace(/\s+\S*$/, "")}…`;
}

export const searchWeb = tool({
  description: [
    "Search the web. You get the best pages, each with the parts of it that matter.",
    "Use it whenever the answer could have changed since you learned it, or when you need a page you do not have.",
    "Describe the page you want instead of listing keywords, and put the time in words, such as latest or December 2026.",
    "Results favour India, so name the place when the question is about another one.",
    "To compare things, search for each at the same time.",
  ].join(" "),
  inputSchema: z.object({
    query: z.string().trim().min(1).describe("The page you want, described in natural language."),
    objective: z
      .string()
      .describe(
        "Goal for this search turn; say which documents should rank first, which should be excluded, and what specific facts or figures to pull from them.",
      ),
    sites: z
      .array(z.string())
      .optional()
      .describe("Only search these sites, such as bbc.com. Use it only when the user named the site."),
  }),
  contextSchema: webAccessSchema,
  execute: async ({ query, objective, sites }, { context: access, abortSignal }) => {
    access.use();
    const { results, notices } = await searchExa(
      {
        query,
        objective,
        type: "auto",
        numResults: RESULTS,
        userLocation: COUNTRY,
        moderation: true,
        contents: { highlights: { maxCharacters: CHARACTERS_PER_RESULT } },
        ...(sites?.length && { includeDomains: sites }),
      },
      { userId: access.userId, signal: abortSignal },
    );
    const notes = notices.map(({ message }) => message);
    if (results.length === 0) {
      notes.push(
        "Nothing was found. That does not prove it does not exist, so search again in other words before you give up.",
      );
    }
    return {
      results: results.map(({ title, url, publishedDate, highlights }) => ({
        title: title ?? url,
        url,
        ...(publishedDate && { published: publishedDate.slice(0, 10) }),
        excerpts: (highlights ?? []).join("\n"),
      })),
      ...(notes.length > 0 && { notes }),
    };
  },
});
