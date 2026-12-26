import "dotenv/config";

import { writeFileSync } from "node:fs";

import type { ModelMessage } from "ai";

import {
  advance,
  type AgentInput,
  type NewJob,
  type ReplyProgress,
  runAgent,
} from "../src/agent-core/index.ts";
import { describeWork } from "../src/jobs/describe-work.ts";
import {
  briefing,
  lastTextOf,
  reportOf,
  toReportMessage,
  toWriterInput,
  WRAP_UP_AFTER_MS,
} from "../src/jobs/reports.ts";

/**
 * Has the real model do whole jobs with real searches, and checks the answers with code. A round costs
 * about $0.06 a case. Read the answers too: code cannot tell whether they are any good.
 *
 *   npm run eval:answers -- [file to write the answers to] [part of a case's name]
 */
interface Case {
  name: string;
  say: string;
  /** How many things the user asked for. */
  count?: number;
  script?: RegExp;
  /** Words that only turn up in an answer in the right language. */
  language?: RegExp;
}

const CASES: Case[] = [
  { name: "phones", say: "Compare 3 phones under 20000", count: 3 },
  { name: "scholarships", say: "Find 3 AI scholarships for Indian students that are still open", count: 3 },
  { name: "internships", say: "Research software internships in Bangalore for summer 2027" },
  { name: "jaipur", say: "Mummy papa ke liye Jaipur ka 3 din ka plan banao, kam chalna pade", language: /\b(hai|hain|ke|ka|ki|aur|mein|se)\b/i },
  { name: "broadband", say: "Compare 4 broadband plans in Bangalore under 1000 a month", count: 4 },
  { name: "hospitals", say: "दिल्ली में 3 अच्छे सरकारी अस्पतालों की तुलना करो", count: 3, script: /[\u0900-\u097f]/g },
];

const LINK = /\]\((https?:[^\s)]+)\)/g;
const started = Date.now();

async function toEnd(input: AgentInput): Promise<{ progress: ReplyProgress; failure?: string; steps: number }> {
  let progress = input.progress ?? { steps: [], text: "" };
  let steps = 0;
  for await (const event of runAgent(input)) {
    progress = advance(progress, event);
    if (event.type === "step") steps += 1;
    if (event.type === "failed") return { progress, steps, failure: event.failure.message };
  }
  return { progress, steps };
}

interface Result {
  name: string;
  problems: string[];
  seconds: number;
  words?: number;
  links?: number;
  answer: string;
  reports: { title: string; brief: string; text: string; steps: number }[];
}

async function run({ name, say, count, script, language }: Case): Promise<Result> {
  const history: ModelMessage[] = [{ role: "user", content: say }];
  const jobs: NewJob[] = [];
  const desk = {
    describe: async () => describeWork([], []),
    start: async (added: NewJob[]) => void jobs.push(...added),
    stop: async () => [],
  };
  const from = Date.now();
  const reply = await toEnd({ history, desk: () => desk });
  const [job] = jobs;
  if (!job) return { name, problems: ["not handed over"], seconds: 0, answer: lastTextOf(reply.progress), reports: [] };

  const wrapUpAt = new Date(from + WRAP_UP_AFTER_MS);
  const reports = await Promise.all(
    job.parts.map(async ({ title, brief }) => {
      const helper: AgentInput = { role: "helper", isBackground: true, history: briefing(brief), wrapUpAt };
      const { progress, failure, steps } = await toEnd(helper);
      return { title, brief, isDone: !failure, text: reportOf(brief, progress), steps };
    }),
  );
  const before = [...history, ...reply.progress.steps];
  const start = { steps: [toReportMessage(job.title, reports)], text: "" };
  const { progress, failure } = await toEnd({ history: before, ...toWriterInput(before, start) });
  const answer = lastTextOf(progress);

  const evidence = reports.map(({ text }) => text).join("\n");
  const links = [...answer.matchAll(LINK)].map(([, url]) => url ?? "");
  const problems: string[] = [];
  if (failure) problems.push(`failed: ${failure}`);
  if (links.length === 0) problems.push("no links");
  const madeUp = links.filter((url) => !evidence.includes(url));
  if (madeUp.length > 0) problems.push(`links from nowhere: ${madeUp.join(" ")}`);
  if (/\]\((?!https?:)/.test(answer)) problems.push("a broken link");
  if (/<\/?think|<tool|tool_call|Earlier I used|<function|startWork|workReports|\bhelpers?\b|the reports?\b/i.test(answer)) problems.push("shows how it works");
  if (script && (answer.match(script)?.length ?? 0) < answer.replace(LINK, "").length / 4) problems.push("wrong script");
  if (language && !language.test(answer)) problems.push("wrong language");
  const words = answer.replace(LINK, "]").split(/\s+/).length;
  if (words > 330) problems.push(`long: ${words} words`);
  if (count) {
    // Each thing starts a line of a list, a row of a table or a heading, with its name in bold.
    const named = answer.match(/^\s*(?:[-*•]|\d+[.)]|#+)?\s*\*\*[^*]+\*\*/gm)?.length ?? 0;
    const rows = Math.max(0, (answer.match(/^\s*\|.*\|\s*$/gm)?.length ?? 0) - 2);
    if (named !== count && rows !== count) problems.push(`names ${named || rows} things instead of ${count}`);
  }
  return { name, problems, seconds: Math.round((Date.now() - from) / 1000), words, links: links.length, answer, reports };
}

const [file = "answers.md", only = ""] = process.argv.slice(2);
const results: Result[] = [];
const queue = CASES.filter(({ name }) => name.includes(only));
await Promise.all(
  Array.from({ length: 2 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { name } = next;
      const result: Result = await run(next).catch((error: unknown) => ({ name, problems: [`broke: ${String(error)}`], seconds: 0, answer: "", reports: [] }));
      results.push(result);
      const { answer: _answer, reports, ...rest } = result;
      console.log(JSON.stringify({ ...rest, steps: reports.map(({ steps }) => steps) }));
    }
  }),
);
writeFileSync(
  file,
  results
    .map(({ name, problems, answer, reports }) =>
      [`# ${name}`, problems.join("; "), answer, ...reports.map(({ title, brief, text }) => `<details>\n## ${title}\n> ${brief}\n\n${text}\n</details>`)].join("\n\n"),
    )
    .join("\n\n---\n\n"),
);
console.log(`${results.filter(({ problems }) => problems.length === 0).length} of ${results.length} without a problem, in ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(0);
