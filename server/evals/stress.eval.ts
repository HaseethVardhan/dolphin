import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import type { ReplyProgress } from "../src/agent-core/index.ts";
import { startTestDatabase } from "../src/testing/database.ts";

/**
 * Many users at once, with three servers that settle and deliver everything twice, while users stop,
 * replace and send. In the end every job must have exactly one answer, or none when it was stopped.
 * It needs a real Postgres, because the test database that we start has only one connection.
 *
 *   createdb dolphin_stress
 *   TEST_DATABASE_URL=postgresql://localhost:5432/dolphin_stress npm run eval:stress -- [users]
 */
if (!process.env.TEST_DATABASE_URL) throw new Error("Set TEST_DATABASE_URL to an empty database.");
await startTestDatabase();
const { db } = await import("../src/prisma/db.ts");
const { JobStore } = await import("../src/jobs/job.store.ts");
const { ChatStore } = await import("../src/chat/chat.store.ts");
const jobs = new JobStore({ db }, { mayBegin: async () => {}, take: async (_tx, userId, amounts) => ({ userId, day: "", amounts }) });
const chat = new ChatStore({ db });

const PARTS = ["a", "b", "c"].map((title) => ({ title, brief: title }));
const users = Array.from({ length: Number(process.argv[2] ?? 80) }, () => randomUUID());
const errors: string[] = [];
const runs = new Set<string>();
let takenTwice = 0;
let isOver = false;

const jitter = () => delay(Math.random() * 30);
const noting = async (what: string, work: Promise<unknown>, expected = /^$/) => {
  await work.catch((error: Error) => {
    if (!expected.test(error.message)) errors.push(`${what}: ${error.message}`);
  });
};

async function server(): Promise<void> {
  while (!isOver) {
    await noting("look", lookOnce());
    await delay(5);
  }
}

async function lookOnce(): Promise<void> {
  for (const { job, subtask } of await jobs.claim(5)) {
    const run = { id: subtask.id, runId: subtask.runId ?? "" };
    if (runs.has(run.runId)) takenTwice += 1;
    runs.add(run.runId);
    const progress = { steps: subtask.steps ?? [], text: "Done." } as unknown as ReplyProgress;
    const settle = async () => {
      await jitter();
      await jobs.settle(job, run, progress, { status: "finished" });
    };
    void noting("settle", settle());
    void noting("settle", settle());
  }
  for (const userId of await jobs.usersWithAnswers()) {
    await Promise.all([noting("deliver", chat.deliver(userId)), noting("deliver", chat.deliver(userId))]);
  }
}

async function live(userId: string, index: number): Promise<void> {
  const say = async (text: string, between = async (_reply: { id: string; runId: string }) => {}) => {
    const reply = { id: randomUUID(), runId: randomUUID() };
    await chat.send(userId, { id: randomUUID(), replyId: reply.id, text }, reply.runId);
    await between(reply);
    await jitter();
    await chat.finish(reply, { steps: [], text: "Yes." }, { status: "finished" });
    return reply;
  };
  const first = await say("Go", async (reply) => {
    const start = () => jobs.start(userId, reply, 0, [{ title: "One", parts: PARTS }, { title: "Two", parts: PARTS }]);
    await Promise.all([start(), start(), start()].map((work) => noting("start", work)));
  });
  if (index % 4 === 0) await noting("stop", jobs.stop(userId));
  if (index % 5 === 1) {
    const again = { id: randomUUID(), runId: randomUUID() };
    await noting("replace", chat.replace(userId, first.id, again.id, again.runId), /moved on/);
    await noting("finish", chat.finish(again, { steps: [], text: "Yes." }, { status: "finished" }));
  }
  for (let round = 0; round < 4; round += 1) {
    await jitter();
    await noting("send", say("And?"));
  }
}

const startedAt = Date.now();
const servers = [server(), server(), server()];
await Promise.all(users.map((userId, index) => noting("live", live(userId, index))));
const openJobs = () => db.orm.public.Job.where((job) => job.status.in(["working", "ready"])).all();
while ((await openJobs()).length > 0 && Date.now() - startedAt < 45_000) await delay(50);
isOver = true;
await Promise.all(servers);

const ends: Record<string, number> = {};
const wrong: string[] = [];
for (const userId of users) {
  const all = await db.orm.public.Job.where({ userId }).all();
  if (all.length !== 2) wrong.push(`${all.length} jobs instead of 2`);
  for (const { id, status } of all) {
    ends[status] = (ends[status] ?? 0) + 1;
    const answers = (await db.orm.public.ChatMessage.where({ id }).all()).length;
    if (answers !== (status === "delivered" ? 1 : 0)) wrong.push(`${status} with ${answers} answers`);
  }
}
const left = (await db.orm.public.Subtask.where((subtask) => subtask.id.isNotNull()).all()).length;
const isGood = wrong.length + errors.length + takenTwice + left === 0 && !ends.working && !ends.ready;
console.log({ ends, wrong, errors: [...new Set(errors)], takenTwice, subtasksLeft: left });
console.log(isGood ? `Good, in ${Date.now() - startedAt} ms` : "BROKEN");
process.exit(isGood ? 0 : 1);
