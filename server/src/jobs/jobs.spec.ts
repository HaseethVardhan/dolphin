import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import type { AssistantMessage, ChatMessage } from "../chat/chat-message.ts";
import { startChatApp } from "../testing/chat-app.ts";
import {
  replyWithError,
  replyWithText,
  replyWithToolCall,
  replyWithToolCalls,
  type Respond,
  sendChunk,
  sendToolCalls,
} from "../testing/model-server.ts";

interface ModelRequest {
  /** Who asks the model: Dolphin in the chat, a helper, or Dolphin writing the answer of a job. */
  by: "chat" | "helper" | "answer";
  /** The last thing the model gets to read. */
  last: string;
  instructions: string;
  tools: string[];
  everything: string;
}

const TEST = { timeout: 9_000 };
const TITLE = "Researching internships";
const PARTS = [
  { title: "Big companies", brief: "Find internships at big companies." },
  { title: "Startups", brief: "Find internships at startups." },
];
const say = (text: string) => replyWithText([text]);

/** Says what it does and starts the work in one step, as the model is told to. */
const startWith = (words: string, ...jobs: object[]): Respond =>
  replyWithToolCalls(
    [["startWork", { jobs: jobs.length > 0 ? jobs : [{ title: TITLE, parts: PARTS }] }]],
    { words },
  );

/** Answers when the test lets it. */
function hold() {
  let release = (_respond: Respond) => {};
  const released = new Promise<Respond>((resolve) => (release = resolve));
  let markClosed = () => {};
  const closed = new Promise<void>((resolve) => (markClosed = resolve));
  let markAsked = () => {};
  const asked = new Promise<void>((resolve) => (markAsked = resolve));
  return {
    respond: async (response: ServerResponse) => {
      response.on("close", markClosed);
      markAsked();
      (await released)(response);
    },
    release: (text: string) => release(say(text)),
    asked,
    closed,
  };
}

let chat: Awaited<ReturnType<typeof startChatApp>>;
let db: typeof chat.db;
let JobStore: typeof import("./job.store.ts").JobStore;
let UsageService: typeof import("../usage/usage.service.ts").UsageService;
let startApp: typeof chat.startServer;
let app: INestApplication;
let url: string;
let userId: string;
let token: string;
let requests: ModelRequest[];
let answer: (request: ModelRequest) => Respond;

async function call<T>(path: string, body?: object, { at = url, as = token } = {}): Promise<T> {
  const response = await fetch(`${at}/chat${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${as}`, "content-type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
  assert.equal(response.status, 200, await response.clone().text());
  return response.json() as Promise<T>;
}

async function send(text: string, at = url): Promise<string> {
  const replyId = randomUUID();
  await call("/messages", { id: randomUUID(), replyId, text }, { at });
  return replyId;
}

const messages = async (at = url) =>
  (await call<{ messages: ChatMessage[] }>("/messages", undefined, { at })).messages;
const texts = async (at = url) => (await messages(at)).map(({ text }) => text);
const work = (at = url) =>
  call<{ work: { id: string; title: string }[]; latestId: string | null }>("/work", undefined, { at });
const asksBy = (by: ModelRequest["by"]) => requests.filter((request) => request.by === by);

async function until<T>(read: () => Promise<T>, isMet: (value: T) => boolean): Promise<T> {
  while (true) {
    const value = await read();
    if (isMet(value)) return value;
    await delay(20);
  }
}

async function ended(replyId: string, at = url): Promise<AssistantMessage> {
  const { reply } = await until(
    () => call<{ reply: AssistantMessage }>(`/replies/${replyId}`, undefined, { at }),
    ({ reply }) => reply.status !== "working",
  );
  return reply;
}

const untilNoWork = (at = url) => until(() => work(at), ({ work }) => work.length === 0);

describe("jobs", { timeout: 90_000 }, () => {
  before(async () => {
    // These tests ask far more often than real work does.
    process.env.LLM_REQUESTS_PER_MINUTE = "100000";
    chat = await startChatApp((body, response) => {
      const { messages, tools = [] } = JSON.parse(body);
      const last = String(messages.at(-1).content);
      const request: ModelRequest = {
        by: messages[0].content.startsWith("You research")
          ? "helper"
          : last.includes("What was found out:")
            ? "answer"
            : "chat",
        last,
        instructions: messages[0].content,
        tools: tools.map((tool: { function: { name: string } }) => tool.function.name),
        everything: body,
      };
      requests.push(request);
      answer(request)(response);
    });
    ({ db, startServer: startApp } = chat);
    ({ JobStore } = await import("./job.store.ts"));
    ({ UsageService } = await import("../usage/usage.service.ts"));
    ({ app, url } = await startApp());
  });

  after(async () => {
    await app.close();
    await chat.stop();
  });

  beforeEach(async () => {
    requests = [];
    userId = randomUUID();
    token = await chat.signToken(userId);
    answer = ({ by }) =>
      by === "helper"
        ? say("Acme takes interns.")
        : by === "answer"
          ? say("Apply at Acme.")
          : startWith("I am looking into internships.");
  });

  it("works on all parts at once while the user chats, and brings one answer", TEST, async () => {
    const helpers = [hold(), hold()];
    const waiting = [...helpers];
    answer = ({ by, last }) => {
      if (by === "helper") return waiting.shift()?.respond ?? assert.fail("one run too many");
      if (by === "answer") return say("Apply at Acme.");
      return last === "Hi" ? say("Hello!") : startWith("I am looking into internships.");
    };

    const replyId = await send("Research internships");
    const reply = await ended(replyId);
    await Promise.all(helpers.map(({ asked }) => asked));

    // One short line, no trace of how the work is done, and no second step of the model.
    assert.equal(reply.text, "I am looking into internships.");
    assert.deepEqual(reply.steps, []);
    assert.equal(asksBy("chat").length, 1);
    const during = await work();
    assert.deepEqual(during.work.map(({ title }) => title), [TITLE]);
    assert.equal(during.latestId, replyId);

    assert.equal((await ended(await send("Hi"))).text, "Hello!");
    assert.match(asksBy("chat").at(-1)?.instructions ?? "", /Under way right now: "Researching internships"/);

    helpers.forEach(({ release }, index) => release(`Report ${index}`));
    const { latestId } = await untilNoWork();

    assert.deepEqual(await texts(), [
      "Research internships",
      "I am looking into internships.",
      "Hi",
      "Hello!",
      "Apply at Acme.",
    ]);
    const [job] = during.work;
    assert.equal(latestId, job?.id);
    const last = (await messages()).at(-1);
    assert.ok(last?.role === "assistant" && last.status === "finished");
    assert.deepEqual(last.steps, []);
    assert.match(asksBy("answer")[0]?.last ?? "", /Report 0.*Report 1|Report 1.*Report 0/s);
    assert.equal(await countSubtasks(job?.id), 0);
  });

  it("gives helpers their brief alone, and only tools that read", TEST, async () => {
    await ended(await send("Research internships. My password is hunter2."));
    await untilNoWork();

    assert.deepEqual(asksBy("helper").map(({ last }) => last).sort(), PARTS.map(({ brief }) => brief));
    for (const { tools, everything } of asksBy("helper")) {
      assert.deepEqual(tools.sort(), ["getCurrentTime", "readWebPages", "searchWeb"]);
      assert.doesNotMatch(everything, /hunter2/);
    }
  });

  it("keeps the answer back until the reply that is being written is done", TEST, async () => {
    const [helper, reply] = [hold(), hold()];
    answer = ({ by, last }) => {
      if (by === "helper") return last.includes("startups") ? helper.respond : say("Report");
      if (by === "answer") return say("Apply at Acme.");
      return last === "Hi" ? reply.respond : startWith("On it.");
    };
    await ended(await send("Research internships"));
    const openId = await send("Hi");
    await reply.asked;

    helper.release("Report");
    await until(jobStatus, (status) => status === "ready");
    await delay(100);
    assert.deepEqual(await texts(), ["Research internships", "On it.", "Hi", ""]);

    reply.release("Hello!");
    await ended(openId);
    await untilNoWork();
    assert.deepEqual((await texts()).slice(-2), ["Hello!", "Apply at Acme."]);
  });

  it("waits for a paused reply, but not for good", TEST, async () => {
    const [helper, reply] = [hold(), hold()];
    answer = ({ by, last }) => {
      if (by === "helper") return last.includes("startups") ? helper.respond : say("Report");
      if (by === "answer") return say("Apply at Acme.");
      return last === "Hi" ? reply.respond : startWith("On it.");
    };
    await ended(await send("Research internships"));
    const pausedId = await send("Hi");
    await reply.asked;
    await call(`/replies/${pausedId}/pause`, {});
    helper.release("Report");
    await until(jobStatus, (status) => status === "ready");
    const { ChatStore } = await import("../chat/chat.store.ts");
    const chatStore = new ChatStore({ db });

    await chatStore.deliver(userId);
    assert.equal((await ended(pausedId)).status, "paused");

    await db.orm.public.ChatMessage.where({ id: pausedId }).updateAll({ updatedAt: new Date(0) });
    await chatStore.deliver(userId);
    assert.equal((await ended(pausedId)).status, "stopped");
    assert.equal((await texts()).at(-1), "Apply at Acme.");
  });

  it("answers with what there is when a part fails", TEST, async () => {
    answer = ({ by, last }) => {
      if (by === "helper") return last.includes("startups") ? replyWithError(403, "Secret") : say("Report");
      return by === "answer" ? say("Startups are missing.") : startWith("On it.");
    };
    await ended(await send("Research internships"));
    await untilNoWork();

    assert.match(asksBy("answer")[0]?.last ?? "", /could not be finished/);
    assert.doesNotMatch(asksBy("answer")[0]?.last ?? "", /Secret/);
    assert.equal((await texts()).at(-1), "Startups are missing.");
  });

  it("says so in the chat when the answer cannot be written, and writes it when asked", TEST, async () => {
    let isDown = true;
    answer = ({ by }) => {
      if (by === "helper") return say("Report");
      if (by === "answer") return isDown ? replyWithError(403, "Secret") : say("Apply at Acme.");
      return startWith("On it.");
    };
    await ended(await send("Research internships"));
    const { latestId } = await untilNoWork();
    const failed = await ended(latestId ?? "");
    assert.equal(failed.status, "failed");

    isDown = false;
    await call(`/replies/${latestId}/resume`, {});
    assert.equal((await ended(latestId ?? "")).text, "Apply at Acme.");
    assert.match(asksBy("answer").at(-1)?.last ?? "", /Report/);
  });

  it("stops work for its owner only, and then never answers", TEST, async () => {
    const helpers = [hold(), hold()];
    const waiting = [...helpers];
    answer = ({ by }) => (by === "helper" ? (waiting.shift()?.respond ?? say("?")) : startWith("On it."));
    await ended(await send("Research internships"));
    await Promise.all(helpers.map(({ asked }) => asked));
    const { work: under } = await work();
    const id = under[0]?.id;
    const as = await chat.signToken(randomUUID());

    await call("/work/stop", {}, { as });
    assert.equal((await work()).work.length, 1);

    assert.deepEqual((await call<{ work: object[] }>("/work/stop", {})).work, []);
    await call("/work/stop", {});
    // Their runs notice when they next save.
    await Promise.all(helpers.map(({ closed }) => closed));
    assert.deepEqual(await texts(), ["Research internships", "On it."]);
    assert.equal(await countSubtasks(id), 0);
    assert.equal(asksBy("answer").length, 0);
  });

  it("changes work by stopping it and starting it again", TEST, async () => {
    const old = [hold(), hold()];
    const waiting = [...old];
    answer = ({ by, last, instructions }) => {
      if (by === "helper") return last === "Remote." ? say("Report") : (waiting.shift()?.respond ?? say("?"));
      if (by === "answer") return say("Remote ones.");
      if (last === "Only remote") {
        const id = /id (\w{8})/.exec(instructions)?.[1];
        return replyWithToolCall("stopWork", JSON.stringify({ id }));
      }
      if (last.includes("stopped")) {
        assert.match(instructions, /Nothing is under way/);
        return startWith("Only remote ones, then.", { title: "Remote", parts: [{ title: "a", brief: "Remote." }] });
      }
      return startWith("On it.");
    };
    await ended(await send("Research internships"));
    await Promise.all(old.map(({ asked }) => asked));

    const reply = await ended(await send("Only remote"));
    assert.equal(reply.text, "Only remote ones, then.");
    assert.deepEqual(reply.steps, []);
    await untilNoWork();
    assert.deepEqual((await texts()).slice(-2), ["Only remote ones, then.", "Remote ones."]);
    assert.equal(asksBy("answer").length, 1);
  });

  it("lets the model speak when it started work without a word", TEST, async () => {
    answer = ({ by, last }) => {
      if (by === "helper") return say("Report");
      if (by === "answer") return say("Apply at Acme.");
      return last.includes("You have begun with") ? say("I am on it.") : startWith("");
    };
    assert.equal((await ended(await send("Research internships"))).text, "I am on it.");
    await untilNoWork();
  });

  it("takes on five things at a time", TEST, async () => {
    const parts = [{ title: "a", brief: "b" }];
    answer = ({ by, last }) => {
      if (by === "helper") return hold().respond;
      return last.includes("Only 5 things") ? say("Five is all I can do.") : startWith("On it.", { title: "T", parts });
    };
    for (const text of ["1", "2", "3", "4", "5"]) await ended(await send(text));

    assert.match((await ended(await send("6"))).text, /Five is all I can do/);
    const { work: under } = await work();
    assert.equal(under.length, 5);
    assert.deepEqual((await call<{ work: object[] }>("/work/stop", {})).work, []);
  });

  it("answers each of several things on its own", TEST, async () => {
    const about = (title: string) => ({ title, parts: [{ title, brief: `Find ${title}.` }] });
    answer = ({ by, last }) => {
      if (by === "helper") return say(`Report on ${last}`);
      if (by === "answer") return say(last.includes("Find phones") ? "Phones." : "Treks.");
      return startWith("I am looking into both.", about("phones"), about("treks"));
    };
    await ended(await send("Phones, and treks"));
    await untilNoWork();

    assert.deepEqual((await texts()).slice(1).sort(), ["I am looking into both.", "Phones.", "Treks."]);
    const found = asksBy("answer").map(({ last }) => last.split("What was found out:")[1] ?? "");
    assert.equal(found.filter((reports) => /phones/.test(reports) && /treks/.test(reports)).length, 0);
  });

  it("gives the writer the chat and the reports as words, with no sign of a tool", TEST, async () => {
    await ended(await send("Internships and phones, please"));
    await untilNoWork();

    const [writer] = asksBy("answer");
    assert.match(writer?.last ?? "", /User: Internships and phones, please\nDolphin: I am looking into internships\./);
    assert.match(writer?.last ?? "", /Acme takes interns/);
    assert.deepEqual(writer?.tools, []);
    assert.doesNotMatch(writer?.everything ?? "", /tool_calls|startWork|workReports/);

    // And neither does a later reply get to see it.
    answer = () => say("Yes.");
    await ended(await send("Is that all?"));
    assert.match(asksBy("chat").at(-1)?.everything ?? "", /Apply at Acme/);
    assert.doesNotMatch(asksBy("chat").at(-1)?.everything ?? "", /workReports/);
  });

  it("takes links that no report has out of the answer", TEST, async () => {
    answer = ({ by }) => {
      if (by === "helper") return say("No links here.");
      if (by === "answer") return say("Apply at [Acme](https://acme.example/jobs).");
      return startWith("On it.");
    };
    await ended(await send("Research internships"));
    await untilNoWork();
    assert.equal((await texts()).at(-1), "Apply at Acme.");
  });

  it("starts work once when the connection to the model is lost right after", TEST, async () => {
    let tries = 0;
    answer = ({ by }) => {
      if (by === "helper") return say("Report");
      if (by === "answer") return say("Apply at Acme.");
      tries += 1;
      if (tries > 1) return startWith("On it.");
      return (response) => {
        sendChunk(response, { content: "On it." });
        sendToolCalls(response, [["startWork", { jobs: [{ title: TITLE, parts: PARTS }] }]]);
        sendChunk(response, {}, "tool_calls");
        setTimeout(() => response.destroy(), 150);
      };
    };
    await ended(await send("Research internships"));
    await untilNoWork();

    assert.equal(tries, 2);
    assert.equal((await db.orm.public.Job.where({ userId }).all()).length, 1);
    assert.equal((await texts()).filter((text) => text === "Apply at Acme.").length, 1);
  });

  it("delivers to others when it cannot deliver to one", TEST, async () => {
    const blocked = await createJob();
    await db.orm.public.ChatMessage.create({ id: blocked.id, userId: randomUUID(), role: "user", text: "Mine" });
    await db.orm.public.Subtask.where({ jobId: blocked.id }).updateAll({ kind: "answer", status: "finished" });
    await db.orm.public.Job.where({ id: blocked.id }).updateAll({ status: "ready" });

    userId = randomUUID();
    token = await chat.signToken(userId);
    await ended(await send("Research internships"));
    await untilNoWork();
    assert.equal((await texts()).at(-1), "Apply at Acme.");
    await db.orm.public.Job.where({ id: blocked.id }).updateAll({ status: "stopped" });
  });

  it("starts work once, and only for the run that writes the reply", TEST, async () => {
    const store = new JobStore({ db }, app.get(UsageService, { strict: false }));
    const reply = { id: randomUUID(), runId: randomUUID() };
    await db.orm.public.ChatMessage.create({ ...reply, userId, role: "assistant", status: "working", leaseExpiresAt: new Date(Date.now() + 60_000) });
    const job = { title: TITLE, parts: PARTS };

    await Promise.all([1, 2, 3].map(() => store.start(userId, reply, 0, [job])));
    assert.equal((await store.open(userId)).length, 1);
    // A step that is tried again can ask for more than it did the first time.
    await store.start(userId, reply, 0, [job, { ...job, title: "Finding treks" }]);
    assert.deepEqual((await store.open(userId)).map(({ title }) => title), [TITLE, "Finding treks"]);
    await store.stop(userId, (await store.open(userId))[1]?.id);

    const lost = { ...reply, runId: randomUUID() };
    await assert.rejects(store.start(userId, lost, 1, [job]), /stopped/);
    await assert.rejects(store.stop(userId, "", lost), /stopped/);
    assert.equal((await store.open(userId)).length, 1);
    await db.orm.public.ChatMessage.where({ id: reply.id }).updateAll({ status: "stopped" });
    await assert.rejects(store.start(userId, reply, 1, [job]), /stopped/);
    await store.stop(userId);
  });

  it("goes on after its server is stopped", TEST, async () => {
    const lost = hold();
    let hasLost = false;
    answer = ({ by, last }) => {
      if (by === "helper" && last.includes("startups") && !hasLost) {
        hasLost = true;
        return lost.respond;
      }
      return by === "helper" ? say("Report") : by === "answer" ? say("Apply at Acme.") : startWith("On it.");
    };
    // The one that is always there would take the work over before a new one could.
    await app.close();
    const first = await startApp();
    await ended(await send("Research internships", first.url), first.url);
    await lost.asked;
    await first.app.close();
    await lost.closed;

    ({ app, url } = await startApp());
    await untilNoWork();
    assert.deepEqual(await texts(), ["Research internships", "On it.", "Apply at Acme."]);
  });

  it("takes a part over from a server that vanished, which can then no longer save", TEST, async () => {
    const lost = hold();
    let hasLost = false;
    answer = ({ by, last }) => {
      if (by === "helper" && last.includes("startups") && !hasLost) {
        hasLost = true;
        return lost.respond;
      }
      return by === "helper" ? say("Report") : by === "answer" ? say("Apply at Acme.") : startWith("On it.");
    };
    await ended(await send("Research internships"));
    await lost.asked;
    const { work: under } = await work();
    await db.orm.public.Subtask.where({ jobId: under[0]?.id ?? "", status: "working" }).updateAll({
      leaseExpiresAt: new Date(0),
    });

    const second = await startApp();
    await untilNoWork();
    lost.release("WRONG");
    await delay(100);
    await second.app.close();

    assert.deepEqual(await texts(), ["Research internships", "On it.", "Apply at Acme."]);
    assert.doesNotMatch(asksBy("answer")[0]?.last ?? "", /WRONG/);
    assert.equal(asksBy("answer").length, 1);
  });

  it("does the work after all when no server was there for an hour", TEST, async () => {
    const job = await createJob();
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    await db.orm.public.Subtask.where({ jobId: job.id }).updateAll({ startedAt: ago(61), leaseExpiresAt: ago(60) });

    const second = await startApp();
    await untilNoWork();
    await second.app.close();

    assert.equal(asksBy("helper").length, 2);
    assert.doesNotMatch(asksBy("answer")[0]?.last ?? "", /could not be finished/);
    assert.equal((await texts()).at(-1), "Apply at Acme.");
  });

  it("writes one answer when the last parts end at the same moment", TEST, async () => {
    const store = new JobStore({ db }, app.get(UsageService, { strict: false }));
    const job = await createJob();
    const claimed = await db.orm.public.Subtask.where({ jobId: job.id }).all();
    const progress = { steps: [], text: "Report" };

    await Promise.all(
      claimed.flatMap(({ id, runId }) => {
        const run = { id, runId: runId ?? "" };
        const settle = () => store.settle(job, run, progress, { status: "finished" });
        return [settle(), settle()];
      }),
    );

    const answers = await db.orm.public.Subtask.where({ jobId: job.id, kind: "answer" }).all();
    assert.equal(answers.length, 1);
    await store.stop(userId);
  });

  it("stops the work of a reply that is written again, and rewrites an answer from its reports", TEST, async () => {
    const helpers = [hold(), hold()];
    const waiting = [...helpers];
    let isAgain = false;
    answer = ({ by }) => {
      if (by === "helper") return waiting.shift()?.respond ?? say("Report");
      if (by === "answer") return isAgain ? say("In other words.") : say("Apply at Acme.");
      return startWith("On it.");
    };
    const firstId = await send("Research internships");
    await ended(firstId);
    await Promise.all(helpers.map(({ asked }) => asked));
    const { work: before } = await work();
    const secondId = randomUUID();
    await call(`/replies/${firstId}/replace`, { id: secondId });
    await ended(secondId);
    const { latestId } = await untilNoWork();
    assert.notEqual(latestId, before[0]?.id);
    assert.deepEqual(await texts(), ["Research internships", "On it.", "Apply at Acme."]);

    isAgain = true;
    const thirdId = randomUUID();
    await call(`/replies/${latestId}/replace`, { id: thirdId });
    assert.equal((await ended(thirdId)).text, "In other words.");
    assert.match(asksBy("answer").at(-1)?.last ?? "", /Report/);
    // The reports come from web pages, which must not get to start or stop anything.
    assert.deepEqual(asksBy("answer").at(-1)?.tools, []);
    assert.deepEqual(await texts(), ["Research internships", "On it.", "In other words."]);
  });

  it("takes answers first, and then one part of each user in turn", TEST, async () => {
    const store = new JobStore({ db }, app.get(UsageService, { strict: false }));
    await app.close();
    const long = new Date(Date.now() - 60_000);
    const isFree = { runId: null, leaseExpiresAt: long };
    const [first, second] = [await createJob(), await createJob()];
    await db.orm.public.Subtask.where((s) => s.jobId.in([first.id, second.id])).updateAll(isFree);
    userId = randomUUID();
    const other = await createJob();
    await db.orm.public.Subtask.where({ jobId: other.id }).updateAll({ ...isFree, leaseExpiresAt: new Date() });
    userId = randomUUID();
    const done = await createJob();
    await db.orm.public.Subtask.where({ jobId: done.id }).updateAll({ ...isFree, kind: "answer", leaseExpiresAt: new Date() });

    const claimed = [...(await store.claim(3)), ...(await store.claim(2))].map(({ job }) => job.userId);

    assert.deepEqual(claimed.slice(0, 2), [done.userId, done.userId]);
    assert.deepEqual(new Set(claimed.slice(2, 4)), new Set([first.userId, other.userId]));
    for (const job of [first, other, done]) await store.stop(job.userId);
    ({ app, url } = await startApp());
  });

  it("starts no more than a day allows", TEST, async () => {
    await app.get(UsageService, { strict: false }).takeNow(userId, { work: 5 });
    answer = ({ last }) => (last.includes("one day allows") ? say("Tomorrow again.") : startWith("On it."));

    assert.match((await ended(await send("Research internships"))).text, /Tomorrow again/);
    assert.deepEqual((await work()).work, []);
  });

  it("counts a piece of work once, and says how much room is left", TEST, async () => {
    const usage = app.get(UsageService, { strict: false });
    const store = new JobStore({ db }, usage);
    const [id, runId] = [randomUUID(), randomUUID()];
    await db.orm.public.ChatMessage.create({ id, userId, role: "assistant", status: "working", runId, leaseExpiresAt: new Date(Date.now() + 60_000) });
    const jobs = [{ title: TITLE, parts: PARTS }];
    // The reply is written again after a crash, and starts the same thing.
    for (let time = 0; time < 2; time += 1) await store.start(userId, { id, runId }, 0, jobs);
    const usedOf = async () => (await usage.view(userId)).today.find(({ kind }) => kind === "work")?.used;
    assert.equal(await usedOf(), 1);
    await usage.takeNow(userId, { work: 3 });
    await assert.rejects(store.start(userId, { id, runId }, 1, [...jobs, ...jobs]), /room for 1 more/);
    assert.equal(await usedOf(), 4);
    await store.stop(userId);
  });

  it("forgets work that is long over", TEST, async () => {
    const add = (status: "delivered" | "working", days: number) =>
      db.orm.public.Job.create({ id: randomUUID(), userId, replyId: randomUUID(), title: TITLE, status, updatedAt: new Date(Date.now() - days * 24 * 60 * 60_000) });
    await add("delivered", 8);
    const kept = [await add("delivered", 6), await add("working", 8)].map(({ id }) => id).sort();
    await new JobStore({ db }, app.get(UsageService, { strict: false })).deleteOld();
    assert.deepEqual((await db.orm.public.Job.where({ userId }).all()).map((job) => job.id).sort(), kept);
    await db.orm.public.Job.where({ userId }).deleteAll();
  });

  /** A job whose parts belong to runs of a server that is not here. */
  async function createJob() {
    const id = randomUUID();
    const job = await db.orm.public.Job.create({ id, userId, replyId: randomUUID(), title: TITLE });
    for (const part of PARTS) {
      await db.orm.public.Subtask.create({
        ...part,
        id: randomUUID(),
        jobId: id,
        kind: "research",
        runId: randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000),
      });
    }
    return job;
  }

  async function jobStatus() {
    return (await db.orm.public.Job.first({ userId }))?.status;
  }

  async function countSubtasks(jobId = "") {
    return (await db.orm.public.Subtask.where({ jobId }).all()).length;
  }
});
