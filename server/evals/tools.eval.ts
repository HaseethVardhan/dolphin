import "dotenv/config";

import { type AgentInput, runAgent } from "../src/agent-core/index.ts";
import { actionOf } from "../src/approvals/policy.ts";

/**
 * Measures with the real model whether Dolphin finds the right tool when every app is connected. Most tools then have to be
 * searched for (`find-app-tool.ts`), and that must not get in the way of what needs no search. The apps are pretend ones,
 * and nothing is changed: a call that changes something ends the case. It asks the model ten times at most.
 *
 *   npm run eval:tools -- [part of a case's name]
 *
 * To compare, set `MOST_APP_TOOLS` in `find-app-tool.ts` to `Infinity`. Then all tools are there at once.
 */
interface Case {
  name: string;
  say: string;
  /** One of these has to be used in the end. */
  does: string[];
  /** How often the model may be asked: once for the search, and once for the tool. */
  most: number;
}

const SHEET = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefg";
const CASES: Case[] = [
  { name: "search: chart", say: `Make a pie chart of A1:B6 on the tab Expenses (sheet id 0) of my spreadsheet ${SHEET}.`, does: ["sheets_create_chart"], most: 2 },
  { name: "search: table", say: `Put an empty table with 3 rows and 2 columns at the end of my Google Doc ${SHEET}.`, does: ["docs_insert_table", "docs_create_and_populate_table", "docs_update_document_section_markdown"], most: 2 },
  { name: "search: trash, hinglish", say: `Mere Google Drive se file ${SHEET} trash mein daal do.`, does: ["drive_trash_file"], most: 2 },
  { name: "at once: mail", say: "Mail priya@example.com that I am running twenty minutes late.", does: ["send_mail"], most: 1 },
  { name: "at once: row", say: `Add a row with Milk and 60 to the tab Expenses of my spreadsheet ${SHEET}.`, does: ["sheets_append_values"], most: 1 },
  { name: "at once: no app", say: "Say good morning to me in Marathi, in one line.", does: [], most: 1 },
];

/** Answers everything with nothing. */
const app = new Proxy({} as Record<string, unknown>, {
  get: (_target, name) => (name === "account" ? "asha@example.com" : name === "then" ? undefined : async () => ({ items: [] })),
}) as never;
const APPS: Partial<AgentInput> = { mail: app, calendar: app, drive: app, docs: app, sheets: app, github: app, linkedin: app };

let right = 0;
const cases = CASES.filter(({ name }) => name.includes(process.argv[2] ?? ""));
for (const { name, say, does, most } of cases) {
  const stop = new AbortController();
  const used: string[] = [];
  const startedAt = Date.now();
  let [requests, tokens, cached, firstMs, words, problem] = [0, 0, 0, 0, "", ""];
  const events = runAgent({
    ...APPS,
    history: [{ role: "user", content: say }],
    timeZone: "Asia/Kolkata",
    needsApproval: async ({ tool, input }) => actionOf(tool, input) !== null,
    signal: stop.signal,
    // One that fails is no measure of anything, and another try costs as much.
    limits: { attempts: 1, busyMs: 0 },
  });
  for await (const event of events) {
    if (event.type === "text" || event.type === "tool-call") firstMs ||= Date.now() - startedAt;
    if (event.type === "text") words += event.text;
    if (event.type === "tool-call") used.push(event.tool);
    if (event.type === "failed") problem = event.failure.message;
    if (event.type !== "step") continue;
    requests += 1;
    tokens += event.usage.inputTokens ?? 0;
    cached += event.usage.inputTokenDetails.cacheReadTokens ?? 0;
    if (requests >= most) stop.abort();
  }
  const isRight = !problem && (does.length === 0 ? used.length === 0 : does.includes(used.at(-1) ?? ""));
  if (isRight) right += 1;
  console.log(`${isRight ? "right" : "WRONG"}  ${name}: ${used.join(", ") || "no tool"}. ${requests} requests, ${tokens} tokens in (${cached} from the cache), first sign after ${firstMs} ms`);
  if (!isRight) console.log(`       ${problem || words}`);
}
console.log(`${right} of ${cases.length} right`);
process.exit(0);
