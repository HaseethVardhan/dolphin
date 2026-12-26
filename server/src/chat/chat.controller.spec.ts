import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { startTestDatabase } from "../testing/database.ts";
import {
  listen,
  replyWithError,
  replyWithText,
  replyWithToolCall,
  type Respond,
  sendChunk,
} from "../testing/model-server.ts";
import type { AssistantMessage, ChatMessage } from "./chat-message.ts";
import type { ReplyEvent } from "./reply-run.ts";

let database: Awaited<ReturnType<typeof startTestDatabase>>;
let db: typeof import("../prisma/db.ts").db;
let startApp: () => Promise<{ app: INestApplication; url: string }>;
let app: INestApplication;
let url: string;
let signToken: (userId: string) => Promise<string>;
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
    database = await startTestDatabase();
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "ES256" };
    const supabase = await listen((_request, response) => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ keys: [jwk] }));
    });
    signToken = (userId) =>
      new SignJWT({})
        .setProtectedHeader({ alg: "ES256", kid: "test-key" })
        .setSubject(userId)
        .setIssuer(`${supabase.url}/auth/v1`)
        .setAudience("authenticated")
        .setExpirationTime("5m")
        .sign(privateKey);

    process.env.SUPABASE_URL = supabase.url;
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_MODEL = "test-model";
    const model = await listen(async (incoming, response) => {
      let body = "";
      for await (const chunk of incoming) body += chunk;
      const parsed = JSON.parse(body);
      if (parsed.reasoning_effort === null) {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            id: "bg-1",
            object: "chat.completion",
            created: Math.floor(Date.now() / 1000),
            model: parsed.model ?? "test-model",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: '{"semantic":[],"procedural":[]}' },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
        );
        return;
      }
      modelRequests.push(parsed);
      responses.shift()?.(response);
    });
    process.env.LLM_BASE_URL = model.url;
    servers.push(supabase, model);

    ({ db } = await import("../prisma/db.ts"));
    const { ChatModule } = await import("./chat.module.ts");
    startApp = async () => {
      const started = await NestFactory.create(ChatModule, {
        logger: false,
        forceCloseConnections: true,
      });
      await started.listen(0, "127.0.0.1");
      return { app: started, url: await started.getUrl() };
    };
    ({ app, url } = await startApp());
  });

  after(async () => {
    await app.close();
    for (const server of servers) server.stop();
    await db.close();
    await database.stop();
  });

  beforeEach(async () => {
    responses = [];
    modelRequests = [];
    token = await signToken(randomUUID());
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

  it("says where in a reply a tool was used, while it is written and after", TEST, async () => {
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
    assert.deepEqual(new Set(used.map(({ at }) => at)), new Set(["Let me look.".length]));
    assert.deepEqual(new Set(used.map(({ subject }) => subject)), new Set(["New York"]));
    assert.equal(replies.at(-1)?.text, "Let me look.\n\nIt is 5.");
    assert.deepEqual((await list()).messages[1], replies.at(-1));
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

  it("rejects callers who are not signed in", TEST, async () => {
    const response = await fetch(`${url}/chat/messages`);

    assert.equal(response.status, 401);
  });

  for (const [problem, body] of [
    ["a blank message", { id: randomUUID(), replyId: randomUUID(), text: "  " }],
    ["a message that is too long", { id: randomUUID(), replyId: randomUUID(), text: "a".repeat(20_001) }],
    ["an id that is not a UUID", { id: "1", replyId: randomUUID(), text: "Hi" }],
    ["an empty body", {}],
  ] as const) {
    it(`rejects ${problem}`, async () => {
      assert.equal((await request("/messages", body)).status, 400);
      assert.equal(modelRequests.length, 0);
    });
  }
});
