import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import { startChatApp } from "../testing/chat-app.ts";
import { listen, replyWithError, replyWithText, replyWithToolCall, type Respond, sendChunk } from "../testing/model-server.ts";
import type { AssistantMessage, ChatMessage } from "./chat-message.ts";
import type { ChatStore } from "./chat.store.ts";

const TEST = { timeout: 10_000 };
const SETTINGS = ["REPLIES_PER_DAY", "RUPEES_PER_DAY", "LIMITS_MODE"];

let chat: Awaited<ReturnType<typeof startChatApp>>;
let app: INestApplication;
let url: string;
let store: ChatStore;
let userId: string;
let token: string;
let responses: Respond[];
let asked: { role: string; content: string }[][];

const say = (text: string) => replyWithText([text]);
const refuse = replyWithError(403, "Invalid API key");

async function ask(path: string, body?: object) {
  const response = await fetch(`${url}${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

const message = (text = "Hi") => ({ id: randomUUID(), replyId: randomUUID(), text });

/** Sends a message, and gives its reply once that is no longer being written. */
async function talk(text: string, ...steps: Respond[]): Promise<AssistantMessage> {
  responses.push(...steps);
  const sent = message(text);
  assert.equal((await ask("/chat/messages", sent)).status, 200);
  return over(sent.replyId);
}

async function over(id: string): Promise<AssistantMessage> {
  while (true) {
    const { reply } = (await ask(`/chat/replies/${id}`)).body;
    if (reply.status !== "working") return reply;
    await delay(10);
  }
}

/** Sends a message whose reply goes on until the test ends it. */
async function open(text = "Tell me a story"): Promise<{ id: string; closed: Promise<void>; finish: (rest: string) => void }> {
  let model: ServerResponse | undefined;
  let markClosed = () => {};
  const closed = new Promise<void>((resolve) => (markClosed = resolve));
  responses.push((response) => {
    model = response;
    response.on("close", markClosed);
    sendChunk(response, { content: "Once " });
  });
  const sent = message(text);
  assert.equal((await ask("/chat/messages", sent)).status, 200);
  while ((await rowOf(sent.replyId))?.text !== "Once ") await delay(10);
  return { id: sent.replyId, closed, finish: (rest) => model && say(rest)(model) };
}

const messages = () => chat.db.orm.public.ChatMessage;
const rowOf = (id: string) => messages().first({ id });
const add = (row: object) => messages().create({ id: randomUUID(), userId, role: "assistant", ...row } as never);
const remind = () => add({ status: "finished", text: "Call mum", steps: [] });
const chatNow = async () => (await ask("/chat/messages")).body.messages as ChatMessage[];
const statuses = async () => (await chatNow()).map((one) => (one.role === "user" ? one.text : one.status));

/** A reply that waits for a yes to a mail. */
async function asking(subject = "Late") {
  const approval = {
    id: randomUUID(), callId: "1", step: 0, tool: "send_mail", key: subject, subject, app: "gmail", action: "send", connectionId: randomUUID(), account: "a@example.com",
    card: { title: "Send this mail?", details: [], text: "Hi", hint: null, isWarning: false, isRisky: false }, target: null, recipients: [], isException: false,
    status: "pending", isAlways: false, askedAt: new Date().toISOString(), decidedAt: null, startedAt: null, output: null,
  };
  const steps = [{ role: "assistant", content: [{ type: "tool-call", toolCallId: "1", toolName: "send_mail", input: { subject } }] }];
  const { id } = await add({ status: "waiting", steps, approvals: [approval] });
  return { id, approvalId: approval.id };
}

const approvalsIn = async (id: string) => ((await rowOf(id))?.approvals as { status: string }[]).map(({ status }) => status);

describe("the open reply", { timeout: 120_000 }, () => {
  before(async () => {
    chat = await startChatApp((body, response) => {
      asked.push(JSON.parse(body).messages);
      (responses.shift() ?? say("Done."))(response);
    });
    ({ app, url } = await chat.startServer());
    store = app.get((await import("./chat.store.ts")).ChatStore);
  });
  after(async () => {
    await app.close();
    await chat.stop();
  });
  beforeEach(async () => {
    [responses, asked] = [[], []];
    userId = randomUUID();
    token = await chat.signToken(userId);
  });
  afterEach(() => {
    for (const name of SETTINGS) delete process.env[name];
  });

  describe("of which there is one", () => {
    it("closes what waits further up when another reply is written", TEST, async () => {
      await add({ role: "user", text: "Mail Priya" });
      const card = await asking();
      const answer = await talkedBefore();

      assert.equal((await ask(`/chat/replies/${answer}/replace`, { id: randomUUID() })).status, 200);

      assert.equal((await rowOf(card.id))?.status, "stopped");
      assert.deepEqual(await approvalsIn(card.id), ["cancelled"]);
      assert.equal((await ask("/chat/work")).body.waitingId, null);
      // A tap that comes late does nothing any more.
      const late = await ask(`/chat/replies/${card.id}/approvals/${card.approvalId}`, { decision: "approve" });
      assert.equal(late.body.reply.status, "stopped");
    });

    it("closes what waits further up when a failed reply goes on", TEST, async () => {
      const failed = await talk("Hi", refuse);
      await messages().where({ id: failed.id }).updateAndCount({ status: "waiting" });
      const card = await asking();
      await messages().where({ id: failed.id }).updateAndCount({ status: "failed", failure: "internal" });

      assert.equal((await ask(`/chat/replies/${failed.id}/resume`, {})).status, 200);

      assert.equal((await rowOf(card.id))?.status, "stopped");
      assert.equal((await over(failed.id)).text, "Done.");
    });

    it("closes another question once one is answered, so that nothing is done twice", TEST, async () => {
      // As it was possible before.
      const [first, second] = [await asking("One"), await asking("Two")];

      await ask(`/chat/replies/${first.id}/approvals/${first.approvalId}`, { decision: "decline" });

      assert.equal((await over(first.id)).status, "finished");
      assert.equal((await rowOf(second.id))?.status, "stopped");
      assert.deepEqual(await approvalsIn(second.id), ["cancelled"]);
      assert.deepEqual((await chatNow()).map(({ id }) => id), [second.id, first.id]);
    });

    it("keeps nothing of a long mail when the user goes on with something else", TEST, async () => {
      const card = await asking();
      const [call] = (await rowOf(card.id))?.steps as object[];
      const read = [
        { role: "assistant", content: [{ type: "tool-call", toolCallId: "0", toolName: "read_mail", input: {} }] },
        { role: "tool", content: [{ type: "tool-result", toolCallId: "0", toolName: "read_mail", output: { type: "text", value: "word ".repeat(2_000) } }] },
      ];
      await messages().where({ id: card.id }).updateAndCount({ steps: [...read, call] as never });

      await talk("Never mind");

      assert.ok(JSON.stringify((await rowOf(card.id))?.steps).length < 2_600);
    });
  });

  describe("and what came by itself", () => {
    it("does not write another answer in place of a reminder", TEST, async () => {
      await talk("Hi", say("Hello."));
      const { id } = await remind();

      const refused = await ask(`/chat/replies/${id}/replace`, { id: randomUUID() });

      assert.equal(refused.status, 409);
      assert.deepEqual(await statuses(), ["Hi", "finished", "finished"]);
      assert.deepEqual((await chatNow()).map((one) => one.role === "assistant" && one.cameByItself), [false, undefined, true]);
      assert.equal(asked.length, 1);
    });

    it("lets a failed reply go on at the end of the chat, with its question as the last thing said", TEST, async () => {
      await talk("Hi", say("Hello."));
      const failed = await talk("What is the capital of France?", refuse);
      await remind();

      const { status, body } = await ask(`/chat/replies/${failed.id}/resume`, {});

      assert.deepEqual([status, body.reply.status], [200, "working"]);
      assert.equal((await over(failed.id)).text, "Done.");
      assert.deepEqual((await chatNow()).map(({ text }) => text), ["Hi", "Hello.", "What is the capital of France?", "Call mum", "Done."]);
      assert.deepEqual(asked.at(-1)?.slice(1).map(({ content }) => content), ["Hi", "Hello.", "Call mum", "What is the capital of France?"]);
      // Once more changes nothing.
      assert.equal((await ask(`/chat/replies/${failed.id}/resume`, {})).body.reply.status, "finished");
    });

    it("does not go back to a failed reply once the user has written something else", TEST, async () => {
      const failed = await talk("One", refuse);
      await talk("Two");
      await remind();

      assert.equal((await ask(`/chat/replies/${failed.id}/resume`, {})).status, 409);
      assert.equal((await rowOf(failed.id))?.status, "failed");
    });
  });

  describe("and the limits", () => {
    it("lets nobody start replies faster than they can read them", TEST, async () => {
      const first = message();
      for (const sent of [first, ...Array.from({ length: 11 }, () => message())]) {
        assert.equal((await ask("/chat/messages", sent)).status, 200);
      }
      const { id } = await openAfterwards();

      const refused = message("Too much");
      const { status, headers, body } = await ask("/chat/messages", refused);

      assert.equal(status, 429);
      assert.ok(Number(headers.get("retry-after")) >= 1);
      assert.deepEqual(Object.keys(body), ["statusCode", "message"]);
      assert.equal(await rowOf(refused.id), null);
      assert.equal((await rowOf(id))?.status, "working");
      // What is here already is only looked up, and stopping is always allowed.
      assert.equal((await ask("/chat/messages", first)).status, 200);
      assert.equal((await ask(`/chat/replies/${id}/pause`, {})).body.reply.status, "paused");
      assert.equal((await ask(`/chat/replies/${id}/resume`, {})).status, 429);
      assert.equal((await rowOf(id))?.status, "paused");
    });

    it("counts a message once, however often it is sent, and refuses the next one when the day is over", TEST, async () => {
      process.env.REPLIES_PER_DAY = "2";
      const sent = message();
      await Promise.all([1, 2, 3].map(() => ask("/chat/messages", sent)));
      await over(sent.replyId);
      assert.equal(await used("replies"), 1);
      const another = randomUUID();
      for (const _ of [1, 2]) assert.equal((await ask(`/chat/replies/${sent.replyId}/replace`, { id: another })).status, 200);
      await over(another);
      assert.equal(await used("replies"), 2);

      const next = message("One more");
      const refused = await ask("/chat/messages", next);

      assert.deepEqual([refused.status, refused.body.code, refused.body.limit.kind], [429, "limit_reached", "replies"]);
      assert.equal(await rowOf(next.id), null);
      assert.equal((await ask(`/chat/replies/${another}/replace`, { id: randomUUID() })).body.code, "limit_reached");
      assert.equal((await rowOf(another))?.status, "finished");
    });

    it("lets an open reply go on when the next message is refused, and a failed one be tried again", TEST, async () => {
      process.env.REPLIES_PER_DAY = "1";
      const reply = await open();
      assert.equal((await ask("/chat/messages", message())).body.code, "limit_reached");
      reply.finish("upon a time.");
      assert.equal((await over(reply.id)).text, "Once upon a time.");

      await messages().where({ id: reply.id }).updateAndCount({ status: "failed", failure: "busy" });
      assert.equal((await ask(`/chat/replies/${reply.id}/resume`, {})).status, 200);
      assert.equal((await over(reply.id)).status, "finished");
      assert.equal(await used("replies"), 1);
    });

    it("starts nothing while the money of the day is gone, and leaves everything as it was", TEST, async () => {
      const reply = await open();
      await ask(`/chat/replies/${reply.id}/pause`, {});
      process.env.RUPEES_PER_DAY = "0";

      for (const refused of [await ask(`/chat/replies/${reply.id}/resume`, {}), await ask("/chat/messages", message())]) {
        assert.deepEqual([refused.status, refused.body.limit.kind], [429, "cost"]);
      }
      assert.deepEqual(await statuses(), ["Tell me a story", "paused"]);
    });
  });

  describe("when a server is lost", () => {
    const lost = (values: object) => add({ status: "working", runId: randomUUID(), leaseExpiresAt: new Date(0), ...values });
    const claim = async (...args: Parameters<ChatStore["claimAbandoned"]>) => {
      const claimed = await store.claimAbandoned(...args);
      return claimed.filter((row) => row.userId === userId);
    };
    /** So that the server of these tests does not take them while they are looked at. */
    const end = () => messages().where({ userId }).updateAndCount({ status: "stopped", leaseExpiresAt: null });

    it("never takes a reply over from itself", TEST, async () => {
      const { id } = await lost({});
      assert.deepEqual(await claim([id]), []);
      assert.deepEqual((await claim([randomUUID()])).map((row) => row.id), [id]);
      await end();
    });

    it("takes those that were lost twice one at a time and after the others, and gives up on them in the end", TEST, async () => {
      const [again, twice, once, given, never] = [
        await lost({ recoveries: 1 }),
        await lost({ recoveries: 1 }),
        await lost({}),
        await lost({ recoveries: 2, runId: null }),
        await lost({ recoveries: 3 }),
      ];
      const first = await claim();
      assert.equal(first[0]?.id, once.id);
      assert.equal(first.filter(({ id }) => id === again.id || id === twice.id).length, 1);
      // A server that was told to stop gave this one away.
      assert.equal(first.find(({ id }) => id === given.id)?.recoveries, 2);
      assert.deepEqual([first.length, first.find(({ id }) => id === never.id)?.failure], [4, "interrupted"]);

      assert.deepEqual(await claim([], false), []);
      const second = await claim();
      assert.deepEqual(second.map(({ recoveries }) => recoveries), [2]);
      await end();
    });

    it("does not hold it against a reply that its server was told to stop", TEST, async () => {
      const { id, runId } = await lost({ leaseExpiresAt: new Date(Date.now() + 15_000) });
      await store.release({ id, runId: runId ?? "" }, { steps: [], text: "Half" });
      const [row] = await claim();
      assert.deepEqual([row?.recoveries, row?.text], [0, "Half"]);
      await end();
    });
  });

  it("has ended when everything of the user is deleted", TEST, async () => {
    const reply = await open();

    const response = await fetch(`${url}/memory/account`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });

    assert.ok(response.ok);
    // By itself it would find out only after a few seconds, and could save something until then.
    assert.equal(await Promise.race([reply.closed.then(() => "ended"), delay(500, "still written")]), "ended");
    assert.deepEqual(await messages().where({ userId }).all(), []);
  });

  it("keeps all that its tools found while it can go on, and then only what later replies see", TEST, async () => {
    const exa = await listen((_request, response) => {
      const results = Array.from({ length: 5 }, (_, index) => ({ title: `Page ${index}`, url: `https://example.com/${index}`, highlights: ["word ".repeat(400)] }));
      response.end(JSON.stringify({ results }));
    });
    process.env.EXA_BASE_URL = exa.url;
    process.env.EXA_API_KEY = "test-key";
    const search = replyWithToolCall("searchWeb", JSON.stringify({ query: "Pune", objective: "Find it." }));
    const lengthOf = async (id: string) => JSON.stringify((await rowOf(id))?.steps).length;
    try {
      const failed = await talk("Search", search, refuse);
      assert.equal(failed.status, "failed");
      const whole = await lengthOf(failed.id);
      assert.ok(whole > 6_000, String(whole));

      await ask(`/chat/replies/${failed.id}/resume`, {});
      assert.equal((await over(failed.id)).status, "finished");
      assert.ok((await lengthOf(failed.id)) < 3_000, String(await lengthOf(failed.id)));
      await talk("Thanks");
      assert.match(asked.at(-1)?.find(({ role }) => role === "tool")?.content ?? "", /^.{2000}\n\[The rest was cut off\.\]$/s);
    } finally {
      exa.stop();
    }
  });

  it("is deleted a month after it was replaced", TEST, async () => {
    const old = new Date(Date.now() - 31 * 24 * 60 * 60_000);
    const [gone, recent, kept] = [
      await add({ status: "replaced", createdAt: old }),
      await add({ status: "replaced" }),
      await add({ status: "finished", createdAt: old }),
    ];
    assert.equal(await store.deleteReplaced(), 1);
    assert.deepEqual([await rowOf(gone.id), (await rowOf(recent.id))?.id, (await rowOf(kept.id))?.id], [null, recent.id, kept.id]);
  });
});

/** A reply that has finished, as the latest message. */
async function talkedBefore(): Promise<string> {
  const steps = [{ role: "assistant", content: [{ type: "text", text: "It is 5." }] }];
  return (await add({ status: "finished", steps })).id;
}

/** The latest reply, made one that is still being written. */
async function openAfterwards(): Promise<{ id: string }> {
  const { id } = await add({ status: "working", runId: randomUUID(), leaseExpiresAt: new Date(Date.now() + 60_000), text: "Once" });
  return { id };
}

async function used(kind: string): Promise<number> {
  return (await chat.db.orm.public.Usage.where({ userId }).all()).find((row) => row.kind === kind)?.used ?? 0;
}
