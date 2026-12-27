import { type LanguageModel, type ModelMessage, tool, wrapLanguageModel } from "ai";
import { z } from "zod";

/**
 * With more tools of apps than this, Dolphin gets the usual ones and finds the others by a search. All of them together
 * are half of what the model can read at once, and it picks the wrong one more often. `Infinity` turns the search off.
 */
const MOST_APP_TOOLS = 50;
const MOST_FOUND = 6;
/** Shorter words are found in nearly every description. */
const SHORTEST_WORD = 3;
const FILLERS = new Set("and the for from into with that this all some any one tool app apps google user".split(" "));
/** What people say, and what the tools are called. */
const ALSO: Record<string, string[]> = {
  add: ["create", "insert", "append"],
  bold: ["format"],
  change: ["update"],
  color: ["format"],
  delete: ["trash", "remove"],
  edit: ["update"],
  freeze: ["properties"],
  make: ["create"],
  new: ["create"],
  picture: ["image"],
  remove: ["delete", "trash"],
  rename: ["update"],
  see: ["permissions"],
  share: ["permission"],
};

interface Found {
  name: string;
  description?: string;
}

/** The tools that Dolphin may use and does not see. */
export type HiddenTools = { tools: Found[] };

export function mustSearch(appTools: readonly string[]): boolean {
  return appTools.length > MOST_APP_TOOLS;
}

export const findAppTool = tool({
  description:
    "Find a tool for something in the user's connected apps that none of your tools can do, such as making a chart, moving a file or editing a table. You can use what it finds in your next step.",
  inputSchema: z.object({
    query: z.string().trim().min(1).describe("What you want to do, in a few English words, with the name of the app, such as: trash a file in drive."),
  }),
  contextSchema: z.custom<HiddenTools>(),
  execute: ({ query }, { context: { tools } }) => {
    const found = findTools(query, tools).slice(0, MOST_FOUND);
    return found.length > 0
      ? { tools: found }
      : { tools: found, note: "Nothing fits. Try once more in other words. If there is still nothing, say that you cannot do this in the app." };
  },
});

/** Those that a search has found or that were used before, in this order. From then on Dolphin sees them. */
export function foundIn(messages: readonly ModelMessage[]): string[] {
  const names = messages.flatMap(({ content }) => {
    if (typeof content === "string") return [];
    return content.flatMap((part): string[] => {
      if (part.type === "tool-call") return [part.toolName];
      if (part.type !== "tool-result" || part.toolName !== "findAppTool" || part.output.type !== "json") return [];
      return (part.output.value as unknown as HiddenTools).tools.map(({ name }) => name);
    });
  });
  return [...new Set(names)];
}

/**
 * The same model, which is told only of these tools. The others are not refused when it asks for one by its name, as it
 * may have seen that earlier in the chat.
 */
export function seeingOnly(model: Exclude<LanguageModel, string>, names: readonly string[]): LanguageModel {
  return wrapLanguageModel({
    model: model as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: {
      transformParams: async ({ params }) => ({
        ...params,
        // In the order of `names`, so that what is found comes last, and what stands before it can be read from the cache.
        tools: names.flatMap((name) => params.tools?.filter((tool) => tool.name === name) ?? []),
      }),
    },
  });
}

/** The best ones first: those with most of the words in their name, and then in their description. */
export function findTools(query: string, tools: Found[]): Found[] {
  const words = wordsOf(query).filter((word) => word.length >= SHORTEST_WORD && !FILLERS.has(word));
  return tools
    .map((tool) => {
      const { name, description = "" } = tool;
      const [names, others] = [wordsOf(name), wordsOf(description)];
      const scoreOf = (word: string) => {
        const inName = names.includes(word) ? 4 : names.some((other) => isLike(word, other)) ? 3 : ALSO[word]?.some((other) => names.includes(other)) ? 2 : 0;
        return inName + (others.some((other) => isLike(word, other)) ? 1 : 0);
      };
      return { tool, score: words.reduce((sum, word) => sum + scoreOf(word), 0) };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ tool }) => tool);
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Also chart and charts, insert and inserting, sheet and spreadsheet. */
function isLike(word: string, other: string): boolean {
  if (word === other) return true;
  const [short, long] = word.length < other.length ? [word, other] : [other, word];
  return short.length > SHORTEST_WORD && (long.startsWith(short) || long.replace(/s$/, "").endsWith(short.replace(/s$/, "")));
}
