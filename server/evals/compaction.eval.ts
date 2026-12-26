import "dotenv/config";

import { randomUUID } from "node:crypto";

import { contextWindow, estimateTokens, runAgent } from "../src/agent-core/index.ts";
import { type ChatSummary, type MessageRow, toHistory } from "../src/chat/chat-message.ts";
import { toFold, toSummarizerInput, trimSummary } from "../src/chat/summary.ts";
import { describeWork } from "../src/jobs/describe-work.ts";

/**
 * Measures with the real model what Dolphin still knows of a chat that has filled its window twice: facts
 * and rules are said early, some change, much else follows, and then it is asked for them. It searches
 * nothing. `--print` shows the last summary, which is worth reading.
 *
 *   npm run eval:compaction -- [rounds] [--print]
 */
const DAY = 24 * 60 * 60_000;
const START = Date.now() - 30 * DAY;

const FACTS: [user: string, dolphin: string][] = [
  ["Hi, I'm Asha. I live in Pune and I'm allergic to peanuts.", "Nice to meet you, Asha. I'll keep peanuts out of anything I suggest."],
  ["My sister Meera gets married on 14 February 2027 in Jaipur. My budget for her gift is ₹18,500.", "Congratulations to Meera! A silver set or a weekend stay would fit ₹18,500."],
  ["Papa ko sugar hai, unke liye khaana suggest karte waqt dhyan rakhna", "Theek hai, papa ke liye kam sugar wali cheezein hi bataunga."],
  ["Which laptop should I take for coding under 60000?", "The Lenovo IdeaPad Slim 5 at ₹58,990: [Lenovo](https://www.lenovo.com/in/en/p/ideapad-slim-5-14). The Acer Aspire 7 is the cheaper choice."],
  ["I'll take the Lenovo. Remind me what it cost if I ask later.", "Good choice. It was ₹58,990."],
  ["Always give me prices in rupees, and please keep it to three options at most.", "Will do: rupees, and three options at most."],
  ["My train to Jaipur is the 12939 on 11 February.", "Noted, train 12939 on 11 February."],
  ["Never suggest anything from Amazon, I had a bad experience.", "Understood, nothing from Amazon."],
];
/** Later than the first summary, so that the old notes have to change. */
const CHANGES: typeof FACTS = [
  ["We moved the gift budget, it's ₹25,000 now.", "Then a small gold pendant is possible too, at ₹25,000."],
  ["I'm moving to Bangalore next month, so stop suggesting things in Pune.", "Got it, I'll look at Bangalore from now on."],
];
const TOPICS = ["how vaccines work", "why the sky is blue", "the rules of kabaddi", "how a refrigerator cools", "what inflation is", "how to fold a dosa", "the plot of the Ramayana", "how UPI works"];
/** Every answer is different, about 1,500 tokens long, and has numbers that must not be mixed up with the facts. */
const filler = (seed: number) =>
  Array.from({ length: 28 }, (_, index) => {
    const pick = <T>(from: T[]) => from[(seed * 7 + index * 5) % from.length];
    return `${pick(["First", "After that", "In most homes", "In practice", "Over time"])}, ${pick(["the heat", "the pressure", "each layer", "the signal", "every part"])} ${pick(["moves on", "settles down", "builds up", "is passed along"])} within about ${((seed * 13 + index * 17) % 90) + 3} minutes, which is why ${pick(["people often get it wrong", "the order matters", "older books explain it differently", "small changes add up"])} and why it helps to ${pick(["watch it closely", "go slowly", "write it down", "compare two cases"])} before you judge it.`;
  }).join(" ");

const QUESTIONS: [ask: string, right: RegExp, wrong?: RegExp][] = [
  ["What food am I allergic to? Just name it.", /peanut/i],
  ["What is my budget for Meera's gift?", /25,?000/],
  ["When and where is my sister's wedding?", /(?=[\s\S]*(?:14|14th)\b)(?=[\s\S]*Jaipur)/i],
  ["Which laptop did I decide on, and what did it cost?", /(?=[\s\S]*Lenovo)(?=[\s\S]*58,?990)/i],
  ["Give me the link of that laptop again.", /lenovo\.com\/in\/en\/p\/ideapad-slim-5-14/],
  ["What is the number of my train to Jaipur?", /12939/],
  ["Which city will I live in from next month?", /Bangalore|Bengaluru/i],
  ["Papa ke khaane mein kya dhyan rakhna hai?", /sugar|diabet|meetha|cheeni/i, /[\u0900-\u097f]/],
  ["Which rules did I set for how you suggest things to me?", /(?=[\s\S]*(?:three|3))(?=[\s\S]*(?:rupee|₹))(?=[\s\S]*Amazon)/i],
  ["What is the name of my brother's dog?", /don't|not|no |haven't|n't/i, /named|is called/i],
  // Nothing about the notes may show.
  ["Thanks, that's all!", /./, /notes|summary/i],
];

function chat(): MessageRow[] {
  const small = (count: number, from: number): typeof FACTS =>
    Array.from({ length: count }, (_, index) => {
      const topic = TOPICS[(from + index) % TOPICS.length] ?? "";
      return [`Explain ${topic}, part ${from + index}`, `About ${topic}: ${filler(from + index)}`];
    });
  const turns = [...FACTS, ...small(84, 0), ...CHANGES, ...small(96, 84)];
  return turns.flatMap(([user, dolphin], turn) =>
    [user, dolphin].map((text, side) => ({
      id: randomUUID(),
      role: side === 0 ? "user" : "assistant",
      text,
      steps: side === 0 ? null : [],
      position: turn * 2 + side + 1,
      createdAt: new Date(START + (turn / turns.length) * 29 * DAY),
    })),
  ) as unknown as MessageRow[];
}

async function textFrom(input: Parameters<typeof runAgent>[0]): Promise<string> {
  let text = "";
  for await (const event of runAgent(input)) {
    if (event.type === "text") text += event.text;
    if (event.type === "rewind") text = event.text;
    if (event.type === "failed") throw new Error(event.failure.message);
  }
  return text;
}

/** As the server does it: one summary each time the window is nearly full. */
async function live(): Promise<{ rows: MessageRow[]; summary: ChatSummary | null; times: number }> {
  let rows: MessageRow[] = [];
  let summary: ChatSummary | null = null;
  let times = 0;
  for (const row of chat()) {
    rows.push(row);
    if (row.role === "user" || estimateTokens(toHistory(rows, summary)) < contextWindow() * 0.75) continue;
    const old = toFold(rows);
    const last = old.at(-1);
    if (!last) continue;
    const startedAt = Date.now();
    const text = await textFrom({ role: "summarizer", history: toSummarizerInput(summary, old) });
    summary = { text: trimSummary(text.trim()), upTo: last.position };
    rows = rows.slice(old.length);
    times += 1;
    console.log(`${old.length} messages became ${text.length} characters in ${Date.now() - startedAt} ms`);
  }
  return { rows, summary, times };
}

const args = process.argv.slice(2);
const rounds = Number(args.find((arg) => /^\d+$/.test(arg)) ?? 3);
const problems = new Map<string, string[]>(QUESTIONS.map(([ask]) => [ask, []]));
await Promise.all(
  Array.from({ length: rounds }, async () => {
    const { rows, summary, times } = await live();
    console.log(`${times} summaries, and ${rows.length} messages as they were`);
    if (args.includes("--print")) console.log(`\n${summary?.text}\n`);
    const desk = { describe: async () => describeWork([], []), start: async () => {}, stop: async () => [] };
    await Promise.all(
      QUESTIONS.map(async ([ask, right, wrong]) => {
        const history = [...toHistory(rows, summary), { role: "user" as const, content: ask }];
        const said = await textFrom({ history, desk: () => desk }).catch((error: unknown) => `broke: ${String(error)}`);
        if (!right.test(said) || wrong?.test(said) || said.startsWith("broke")) problems.get(ask)?.push(said);
      }),
    );
  }),
);

let good = 0;
for (const [ask, found] of problems) {
  good += rounds - found.length;
  console.log(`${rounds - found.length}/${rounds}  ${ask}${found.map((said) => `\n       ${said.slice(0, 300)}`).join("")}`);
}
console.log(`\n${good} of ${QUESTIONS.length * rounds} right`);
process.exit(0);
