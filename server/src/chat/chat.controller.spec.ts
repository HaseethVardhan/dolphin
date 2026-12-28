import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import { startChatApp } from "../testing/chat-app.ts";
import {
  listen,
  replyWithError,
  replyWithText,
  replyWithToolCall,
  replyWithToolCalls,
  type Respond,
  sendChunk,
} from "../testing/model-server.ts";
import type { AssistantMessage, ChatMessage } from "./chat-message.ts";
import type { ReplyEvent } from "./reply-run.ts";

let chat: Awaited<ReturnType<typeof startChatApp>>;
let db: typeof chat.db;
let startApp: typeof chat.startServer;
let app: INestApplication;
let url: string;
let signToken: (userId: string) => Promise<string>;
let userId: string;
let token: string;
let servers: Array<{ stop: () => void }>;
let responses: Respond[];
let modelRequests: Array<{ messages: Array<{ role: string; content: string }> }>;

const say = (...text: string[]) => replyWithText(text);
const refuse = replyWithError(403, "Invalid API key");

/** Says something, then leaves the model busy until the test lets it finish or the request ends. */
function sayAndHang(content: string) {
  let hung: ServerResponse | undefined;
  let markClosed = () => {};
  const closed = new Promise<void>((resolve) => (markClosed = resolve));
  return {
    respond: (response: ServerResponse) => {
      hung = response;
      response.on("close", markClosed);
      sendChunk(response, { content });
    },
    add: (more: string) => {
      assert.ok(hung);
      sendChunk(hung, { content: more });
    },
    finish: (rest: string) => {
      assert.ok(hung);
      say(rest)(hung);
    },
    closed,
  };
}

function request(path: string, body?: unknown, { at = url, as = token, ...options } = {}) {
  return fetch(`${at}/chat${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${as}`, "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    ...options,
  });
}

async function json<T>(response: Promise<Response>): Promise<T> {
  const received = await response;
  assert.equal(received.status, 200, await received.clone().text());
  return received.json() as Promise<T>;
}

async function send(text: string, options?: { at?: string }) {
  const ids = { id: randomUUID(), replyId: randomUUID() };
  await json(request("/messages", { ...ids, text }, options));
  return ids.replyId;
}

const act = async (replyId: string, action: string, body: object = {}, options?: { at?: string }) =>
  (await json<{ reply: AssistantMessage }>(request(`/replies/${replyId}/${action}`, body, options))).reply;

const list = (query = "", options?: { at?: string; as?: string }) =>
  json<{ messages: ChatMessage[]; nextBefore: number | null }>(
    request(`/messages${query}`, undefined, options),
  );

async function events(replyId: string, options?: { at?: string }): Promise<ReplyEvent[]> {
  const response = await request(`/replies/${replyId}/events`, undefined, options);
  const lines = (await response.text()).split("\n").filter(Boolean);
  return lines.map((line) => JSON.parse(line));
}

/** What the app ends up with after applying every event. */
async function outcome(replyId: string, options?: { at?: string }): Promise<AssistantMessage> {
  const last = (await events(replyId, options)).filter(({ type }) => type === "reply").at(-1);
  assert.ok(last?.type === "reply" && last.reply.role === "assistant");
  return last.reply;
}

async function untilText(replyId: string, text: string): Promise<void> {
  while (true) {
    const { reply } = await json<{ reply: AssistantMessage }>(request(`/replies/${replyId}`));
    if (reply.text === text) return;
    await delay(10);
  }
}

async function untilSaved(replyId: string, text: string): Promise<void> {
  while ((await db.orm.public.ChatMessage.first({ id: replyId }))?.text !== text) await delay(20);
}

const TEST = { timeout: 8_000 };
const texts = (messages: ChatMessage[]) => messages.map(({ text }) => text);

describe("chat", { timeout: 60_000 }, () => {
  before(async () => {
    servers = [];
    chat = await startChatApp((body, response) => {
      modelRequests.push(JSON.parse(body));
      responses.shift()?.(response);
    });
    ({ db, signToken, startServer: startApp } = chat);
    ({ app, url } = await startApp());
  });

  after(async () => {
    await app.close();
    for (const server of servers) server.stop();
    await chat.stop();
  });

  beforeEach(async () => {
    responses = [];
    modelRequests = [];
    userId = randomUUID();
    token = await signToken(userId);
  });

  it("streams a reply with its tools, and saves the chat", TEST, async () => {
    const london = JSON.stringify({ timeZone: "Europe/London" });
    responses = [replyWithToolCall("getCurrentTime", london), say("Abhi ", "शाम के ", "5")];

    const replyId = await send("  What time is it?  ");
    const received = await events(replyId);

    const steps = [
      { id: "0", tool: "getCurrentTime", status: "done", subject: "London", at: 0 },
    ];
    const final = received.at(-1);
    assert.ok(final?.type === "reply" && final.reply.role === "assistant");
    assert.equal(final.reply.status, "finished");
    assert.equal(final.reply.text, "Abhi शाम के 5");
    assert.deepEqual(final.reply.steps, steps);

    const { messages, nextBefore } = await list();
    assert.deepEqual(texts(messages), ["What time is it?", "Abhi शाम के 5"]);
    assert.deepEqual(messages[1], final.reply);
    assert.equal(nextBefore, null);
  });

  it("hides pre-tool text while keeping the tool step and final answer", TEST, async () => {
    const zone = JSON.stringify({ timeZone: "America/New_York" });
    responses = [
      (response) => {
        sendChunk(response, { content: "Let me look." });
        replyWithToolCall("getCurrentTime", zone)(response);
      },
      say("It is 5."),
    ];

    const replyId = await send("What time is it in New York?");
    const received = await events(replyId);

    const replies = received.flatMap((event) => (event.type === "reply" ? [event.reply] : []));
    const used = replies.flatMap(({ steps }) => steps);
    assert.deepEqual(new Set(used.map(({ at }) => at)), new Set([0]));
    assert.deepEqual(new Set(used.map(({ subject }) => subject)), new Set(["New York"]));
    assert.equal(replies.at(-1)?.text, "It is 5.");
    assert.deepEqual((await list()).messages[1], replies.at(-1));
  });

  it("shows what was written before a tool when nothing comes after it", TEST, async () => {
    responses = [replyWithToolCalls([["getCurrentTime", {}]], { words: "It is late." }), say("")];

    const reply = await outcome(await send("What time is it?"));

    assert.equal(reply.status, "finished");
    assert.equal(reply.text, "It is late.");
    assert.equal(modelRequests.length, 2);
    assert.deepEqual((await list()).messages[1], reply);
  });

  it("shows what it searched for, and searches for this user without naming them", TEST, async () => {
    const userId = randomUUID();
    token = await signToken(userId);
    const searches: string[] = [];
    const exa = await listen(async (incoming, response) => {
      let body = "";
      for await (const chunk of incoming) body += chunk;
      searches.push(body);
      response.end(JSON.stringify({ results: [] }));
    });
    servers.push(exa);
    process.env.EXA_BASE_URL = exa.url;
    process.env.EXA_API_KEY = "test-key";
    const input = JSON.stringify({ query: "weather in Pune", objective: "Find it." });
    responses = [replyWithToolCall("searchWeb", input), say("Sunny.")];

    const { steps } = await outcome(await send("Weather?"));

    assert.deepEqual(steps, [
      { id: "0", tool: "searchWeb", status: "done", subject: "weather in Pune", at: 0 },
    ]);
    assert.equal(searches.length, 1);
    assert.equal(JSON.parse(searches[0] ?? "").userIdentifier.length, 64);
    assert.ok(!searches[0]?.includes(userId));
  });

  it("sends new text as it is written", TEST, async () => {
    const model = sayAndHang("One");
    responses = [model.respond];
    const replyId = await send("Count");
    await untilText(replyId, "One");

    const received = events(replyId);
    await delay(50);
    model.finish(", two");

    assert.deepEqual(
      (await received).filter(({ type }) => type === "text"),
      [{ type: "text", text: ", two" }],
    );
  });

  it("gives the model the earlier chat, with the tools it used", TEST, async () => {
    responses = [replyWithToolCall("getCurrentTime"), say("Noted."), say("Rohan")];

    await outcome(await send("My friend is Rohan."));
    await outcome(await send("Who is my friend?"));

    assert.deepEqual(
      modelRequests.at(-1)?.messages.slice(1).map(({ role }) => role),
      ["user", "assistant", "tool", "assistant", "user"],
    );
  });

  it("keeps writing when the app disconnects", TEST, async () => {
    const model = sayAndHang("Hello");
    responses = [model.respond];
    const replyId = await send("Hi");
    await untilText(replyId, "Hello");
    const connection = new AbortController();
    const stream = await request(`/replies/${replyId}/events`, undefined, {
      signal: connection.signal,
    } as object);
    await stream.body?.getReader().read();
    connection.abort();

    model.finish(" there");

    assert.equal((await outcome(replyId)).text, "Hello there");
  });

  it("sends a message once, however often the app asks", TEST, async () => {
    const model = sayAndHang("Hello");
    responses = [model.respond];
    const message = { id: randomUUID(), replyId: randomUUID(), text: "Hi" };

    await Promise.all([1, 2, 3].map(() => json(request("/messages", message))));
    await untilText(message.replyId, "Hello");
    await json(request("/messages", message));
    model.finish(".");

    assert.equal((await outcome(message.replyId)).text, "Hello.");
    assert.deepEqual(texts((await list()).messages), ["Hi", "Hello."]);
    assert.equal(modelRequests.length, 1);
  });

  it("stops the open reply when the user sends something new", TEST, async () => {
    const model = sayAndHang("Let me");
    responses = [model.respond, say("Sure")];
    const firstId = await send("Tell me a story");
    await untilText(firstId, "Let me");

    const secondId = await send("Never mind");
    await model.closed;

    assert.equal((await outcome(secondId)).text, "Sure");
    const [, first] = (await list()).messages;
    assert.ok(first?.role === "assistant");
    assert.equal(first.status, "stopped");
    assert.equal((await act(firstId, "pause")).status, "stopped");
    assert.equal(first.text, "Let me");
  });

  it("pauses a reply and goes on from the same place", TEST, async () => {
    const model = sayAndHang("Rivers begin in small str");
    responses = [model.respond, say("\nstreams.")];
    const replyId = await send("Tell me about rivers");
    await untilText(replyId, "Rivers begin in small str");

    const paused = await act(replyId, "pause");
    await model.closed;
    assert.equal(paused.status, "paused");
    assert.equal(paused.text, "Rivers begin in small str");
    assert.equal((await act(replyId, "pause")).status, "paused");
    assert.equal((await outcome(replyId)).status, "paused");
    assert.equal(modelRequests.length, 1);

    assert.equal((await act(replyId, "resume")).status, "working");
    const reply = await outcome(replyId);
    assert.equal(reply.status, "finished");
    assert.equal(reply.text, "Rivers begin in small streams.");
  });

  it("leaves a finished reply finished when it is paused too late", TEST, async () => {
    responses = [say("Hello")];
    const replyId = await send("Hi");
    await outcome(replyId);

    assert.equal((await act(replyId, "pause")).status, "finished");
  });

  it("hides provider details when the model fails, and goes on after the finished tools", TEST, async () => {
    responses = [replyWithToolCall("getCurrentTime"), refuse, say("It is 5.")];
    const replyId = await send("What time is it?");

    const failed = await outcome(replyId);
    assert.equal(failed.status, "failed");
    assert.equal(failed.failure, "internal");
    assert.doesNotMatch(JSON.stringify(failed), /API key/);

    await act(replyId, "resume");
    const reply = await outcome(replyId);
    assert.equal(reply.status, "finished");
    assert.equal(reply.failure, null);
    assert.equal(reply.steps.length, 1);
    assert.equal(modelRequests.at(-1)?.messages.at(-1)?.role, "tool");
  });

  it("writes another reply without losing the first or showing it to the model", TEST, async () => {
    responses = [say("First"), say("Second")];
    const firstId = await send("Hi");
    await outcome(firstId);
    const secondId = randomUUID();

    await act(firstId, "replace", { id: secondId });
    await act(firstId, "replace", { id: secondId });

    assert.equal((await outcome(secondId)).text, "Second");
    assert.deepEqual(texts((await list()).messages), ["Hi", "Second"]);
    assert.equal(modelRequests.length, 2);
    assert.doesNotMatch(JSON.stringify(modelRequests[1]), /First/);
    assert.equal((await db.orm.public.ChatMessage.first({ id: firstId }))?.status, "replaced");
  });

  it("refuses to change a reply the chat has moved on from", TEST, async () => {
    responses = [say("First"), say("Second")];
    const firstId = await send("One");
    await outcome(firstId);
    await outcome(await send("Two"));

    const response = await request(`/replies/${firstId}/replace`, { id: randomUUID() });

    assert.equal(response.status, 409);
  });

  it("lists a long chat in pages", TEST, async () => {
    responses = [say("1"), say("2"), say("3")];
    for (const text of ["a", "b", "c"]) await outcome(await send(text));

    const newest = await list("?limit=4");
    assert.deepEqual(texts(newest.messages), ["b", "2", "c", "3"]);
    const oldest = await list(`?limit=4&before=${newest.nextBefore}`);
    assert.deepEqual(texts(oldest.messages), ["a", "1"]);
    assert.equal(oldest.nextBefore, null);
  });

  it("keeps each user's chat to that user", TEST, async () => {
    responses = [say("Hello")];
    const replyId = await send("Hi");
    await outcome(replyId);
    const as = await signToken(randomUUID());

    assert.deepEqual((await list("", { as })).messages, []);
    assert.equal((await request(`/replies/${replyId}`, undefined, { as })).status, 404);
    assert.equal((await request(`/replies/${replyId}/pause`, {}, { as })).status, 404);
    const stream = await request(`/replies/${replyId}/events`, undefined, { as });
    assert.equal((await stream.text()).trim(), "");
  });

  it("hands a reply to the next server when this one is told to stop", TEST, async () => {
    const model = sayAndHang("Rivers begin in small str");
    responses = [model.respond, say("\nstreams.")];
    const first = await startApp();
    const replyId = await send("Tell me about rivers", { at: first.url });
    await untilSaved(replyId, "Rivers begin in small str");

    await first.app.close();
    await model.closed;
    const second = await startApp();

    const reply = await outcome(replyId, { at: second.url });
    await second.app.close();
    assert.equal(reply.status, "finished");
    assert.equal(reply.text, "Rivers begin in small streams.");
  });

  it("takes over from a server that vanished, which can then no longer save", TEST, async () => {
    const model = sayAndHang("Rivers begin in small str");
    responses = [model.respond, say("\nstreams.")];
    const replyId = await send("Tell me about rivers");
    await untilSaved(replyId, "Rivers begin in small str");
    await db.orm.public.ChatMessage.where({ id: replyId }).updateAll({ leaseExpiresAt: new Date(0) });

    const second = await startApp();
    const reply = await outcome(replyId, { at: second.url });
    model.finish(" WRONG");
    await delay(700);

    assert.equal(reply.text, "Rivers begin in small streams.");
    assert.equal((await list("", { at: second.url })).messages.at(-1)?.text, reply.text);
    await second.app.close();
  });

  it("gives up on a reply that keeps losing its server", TEST, async () => {
    responses = [sayAndHang("Hello").respond];
    const replyId = await send("Hi");
    await untilSaved(replyId, "Hello");
    await db.orm.public.ChatMessage.where({ id: replyId }).updateAll({
      leaseExpiresAt: new Date(0),
      recoveries: 5,
    });

    const second = await startApp();
    const reply = await outcome(replyId, { at: second.url });
    await second.app.close();

    assert.equal(reply.status, "failed");
    assert.equal(reply.failure, "interrupted");
    assert.equal(reply.text, "Hello");
  });

  it("works across servers: one writes, the other shows, repeats and pauses", TEST, async () => {
    const model = sayAndHang("Hello");
    responses = [model.respond];
    const other = await startApp();
    const message = { id: randomUUID(), replyId: randomUUID(), text: "Hi" };
    await json(request("/messages", message));
    await untilSaved(message.replyId, "Hello");

    await json(request("/messages", message, { at: other.url }));
    const watched = outcome(message.replyId, { at: other.url });
    await delay(50);
    const paused = await act(message.replyId, "pause", {}, { at: other.url });

    assert.equal(paused.text, "Hello");
    assert.equal((await watched).status, "paused");
    assert.equal((await watched).text, "Hello");
    await model.closed;
    assert.equal(modelRequests.length, 1);
    await other.app.close();
  });

  it("keeps the last words when another server pauses the reply", TEST, async () => {
    const model = sayAndHang("One");
    responses = [model.respond];
    const other = await startApp();
    const replyId = await send("Count");
    await untilSaved(replyId, "One");

    model.add(" two");
    await untilText(replyId, "One two");
    await act(replyId, "pause", {}, { at: other.url });
    await model.closed;
    await untilSaved(replyId, "One two");

    assert.equal((await outcome(replyId)).status, "paused");
    await other.app.close();
  });

  it("saves text that Postgres would refuse", TEST, async () => {
    const steps = [{ role: "assistant", content: "Bye\0 \ud83d" }];
    responses = [say("Hi\0 there")];
    const replyId = await send("Hello\0 you");

    assert.equal((await outcome(replyId)).status, "finished");
    assert.deepEqual(texts((await list()).messages), ["Hello you", "Hi there"]);

    const { ChatStore } = await import("./chat.store.ts");
    const runId = randomUUID();
    await db.orm.public.ChatMessage.where({ id: replyId }).updateAll({ runId });
    const store = new ChatStore({ db });
    assert.ok(await store.saveLastWords({ id: replyId, runId }, { steps, text: "" } as never));
    assert.equal((await list()).messages.at(-1)?.text, "Bye \ufffd");
  });

  it("resumes here at once a reply that another server has just paused", TEST, async () => {
    const [first, second] = [sayAndHang("One "), sayAndHang("two ")];
    responses = [first.respond, second.respond];
    const other = await startApp();
    const replyId = await send("Count");
    await untilSaved(replyId, "One ");

    await act(replyId, "pause", {}, { at: other.url });
    await act(replyId, "resume");
    await first.closed;
    await untilText(replyId, "One two ");
    const received = events(replyId);
    await delay(50);
    second.finish("three");

    // Text events come only from the run itself, so the server still knows which run it is.
    assert.ok((await received).some((event) => event.type === "text" && event.text === "three"));
    assert.equal((await outcome(replyId)).text, "One two three");
    await other.app.close();
  });

  it("leaves a reply finished that ends on another server just as it is resumed", TEST, async () => {
    const userId = randomUUID();
    const run = { id: randomUUID(), runId: randomUUID() };
    await db.orm.public.ChatMessage.create({ ...run, userId, role: "assistant", status: "paused", text: "Half" });
    const { ChatStore } = await import("./chat.store.ts");
    const store = new ChatStore({ db });
    // The other server saves the end right after this one has read that the reply is paused.
    const finishFirst = {
      transaction: (apply: (tx: object) => Promise<unknown>) =>
        db.transaction((tx) => {
          const { ChatMessage } = tx.orm.public;
          let reads = 0;
          const first = async (where: object) => {
            const row = await ChatMessage.first(where);
            reads += 1;
            if (reads === 1) {
              const end = { status: "finished" as const, text: "All of it.", runId: null };
              await ChatMessage.where(run).updateAndCount(end);
            }
            return row;
          };
          const messages = { first, where: ChatMessage.where.bind(ChatMessage) };
          return apply({ raw: tx.raw, execute: tx.execute.bind(tx), orm: { public: { ChatMessage: messages } } });
        }),
    };

    const row = await new ChatStore({ db: finishFirst } as never).resume(userId, run.id, randomUUID());

    assert.deepEqual([row.status, row.text], ["finished", "All of it."]);
    assert.equal((await store.find(userId, run.id))?.status, "finished");
  });

  it("leaves a message that comes while the server stops to the next one, at once", TEST, async () => {
    responses = [say("Hello")];
    const { ChatService } = await import("./chat.service.ts");
    const first = await startApp();
    await first.app.get(ChatService).beforeApplicationShutdown();
    const replyId = await send("Hi", { at: first.url });

    const second = await startApp();
    assert.equal((await outcome(replyId, { at: second.url })).text, "Hello");
    await first.app.close();
    await second.app.close();
  });

  it("takes only a reply for a reply, and never tells what was said in a call", TEST, async () => {
    const userId = randomUUID();
    token = await signToken(userId);
    const id = randomUUID();
    const steps = [{ role: "assistant", content: "Said aloud" }];
    await db.orm.public.ChatMessage.create({ id, userId, role: "user", callSeconds: 60, steps });

    assert.equal((await request(`/replies/${id}`)).status, 404);
    assert.equal((await (await request(`/replies/${id}/events`)).text()).trim(), "");
  });

  it("deletes an account, which is not taken for a memory", TEST, async () => {
    responses = [say("Hello")];
    await outcome(await send("Hi"));
    const remove = async (path: string) => {
      const response = await fetch(`${url}/memory/${path}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
      return response.status;
    };

    assert.equal(await remove(randomUUID()), 404);
    assert.equal(await remove("account"), 202);
    assert.deepEqual((await list()).messages, []);
  });

  it("refuses ids that are taken, and changes nothing", TEST, async () => {
    responses = [say("First"), say("Second")];
    const mine = { id: randomUUID(), replyId: randomUUID(), text: "Mine" };
    await json(request("/messages", mine));
    await outcome(mine.replyId);
    const as = await signToken(randomUUID());
    const theirs = { id: randomUUID(), replyId: randomUUID(), text: "Theirs" };
    await json(request("/messages", theirs, { as }));

    for (const [path, body] of [
      ["/messages", { ...mine, id: theirs.id }],
      ["/messages", { ...mine, id: randomUUID(), replyId: theirs.replyId }],
      ["/messages", { ...mine, id: randomUUID(), replyId: mine.id }],
      ["/messages", { ...mine, id: mine.replyId, replyId: randomUUID() }],
      ["/messages", { ...mine, replyId: randomUUID() }],
      [`/replies/${mine.replyId}/replace`, { id: theirs.replyId }],
      [`/replies/${mine.replyId}/replace`, { id: mine.id }],
    ] as const) {
      assert.equal((await request(path, body)).status, 409, JSON.stringify([path, body]));
    }
    assert.deepEqual(texts((await list()).messages), ["Mine", "First"]);
    assert.deepEqual((await list("", { as })).messages.map(({ id }) => id), [theirs.id, theirs.replyId]);
  });

  it("knows an id in capital letters", TEST, async () => {
    responses = [say("First"), say("Second")];
    const replyId = await send("Hi");
    await outcome(replyId);
    const newId = randomUUID();

    assert.equal((await act(replyId.toUpperCase(), "replace", { id: newId.toUpperCase() })).id, newId);
    assert.equal((await outcome(newId)).text, "Second");
  });

  it("lists files in their order, without the words that are in them", TEST, async () => {
    const file = (name: string) => ({ id: randomUUID(), name, kind: "text", size: 5, width: null, height: null });
    const files = [file("b.txt"), file("a.txt")];
    const attachments = files.map((one) => ({ ...one, contents: { text: "Secret" } }));
    await db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "user", text: "Look", attachments });
    await db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "user", text: "No files" });
    const { ChatStore } = await import("./chat.store.ts");

    const [first, second] = (await list()).messages;

    assert.ok(first?.role === "user" && second?.role === "user");
    assert.deepEqual(first.attachments, files);
    assert.equal(second.attachments, undefined);
    // They are not even loaded.
    const { rows } = await app.get(ChatStore).page(userId, { limit: 50 });
    assert.doesNotMatch(JSON.stringify(rows), /Secret/);
  });

  it("keeps what a user reports, once for each answer and with the last reason", TEST, async () => {
    responses = [say("Hello")];
    const replyId = await send("Hi");
    await outcome(replyId);
    const report = (id: string, reason: string, options = {}) => request(`/replies/${id}/report`, { reason }, options);
    const reports = () => db.orm.public.ReportedReply.where({ userId }).all();

    assert.deepEqual(await json(report(replyId, "untrue")), { reported: true });
    assert.deepEqual(await json(report(replyId, "harmful")), { reported: true });
    assert.deepEqual((await reports()).map((row) => [row.replyId, row.reason]), [[replyId, "harmful"]]);

    assert.equal((await report(replyId, "boring")).status, 400);
    assert.equal((await report(randomUUID(), "other")).status, 404);
    assert.equal((await report(replyId, "other", { as: await signToken(randomUUID()) })).status, 404);

    for (let index = 0; index < 19; index += 1) await db.orm.public.ReportedReply.create({ replyId: randomUUID(), userId, reason: "other" });
    const other = await db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "assistant", status: "finished", text: "Hi" });
    const refused = await report(other.id, "other");
    assert.deepEqual([refused.status, (await refused.json()).code], [429, "limit_reached"]);
    assert.equal((await reports()).length, 20);
    // The reason can still be changed.
    assert.equal((await report(replyId, "untrue")).status, 200);
  });

  it("rejects callers who are not signed in", TEST, async () => {
    const response = await fetch(`${url}/chat/messages`);

    assert.equal(response.status, 401);
  });

  for (const [problem, body] of [
    ["a blank message", { id: randomUUID(), replyId: randomUUID(), text: "  " }],
    ["a message that is too long", { id: randomUUID(), replyId: randomUUID(), text: "a".repeat(20_001) }],
    ["one id for the message and its reply", ((id) => ({ id, replyId: id, text: "Hi" }))(randomUUID())],
    ["an id that is not a UUID", { id: "1", replyId: randomUUID(), text: "Hi" }],
    ["an empty body", {}],
  ] as const) {
    it(`rejects ${problem}`, async () => {
      assert.equal((await request("/messages", body)).status, 400);
      assert.equal(modelRequests.length, 0);
    });
  }
});
