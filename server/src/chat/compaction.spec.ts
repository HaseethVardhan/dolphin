import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { startChatApp } from "../testing/chat-app.ts";
import { replyWithError, replyWithText, type Respond, sendChunk, sendData } from "../testing/model-server.ts";
import type { AssistantMessage, ChatMessage } from "./chat-message.ts";

const TEST = { timeout: 15_000 };
/**
 * A small one, so that a test fills it soon. The instructions and tools take 3,900 tokens of it, so a chat makes it nearly full
 * from 14,800 tokens, and full from 19,500.
 */
const WINDOW = 25_000;
/** About 500 tokens. 15 turns are nearly full, and 25 are more than fit. */
const LONG = "word ".repeat(400);

let chat: Awaited<ReturnType<typeof startChatApp>>;
let server: Awaited<ReturnType<typeof chat.startServer>>;
let userId: string;
let token: string;
/** What the model was asked, for replies and for summaries. */
let asked: { replies: string[][]; summaries: string[] };
let answerSummary: (asked: string) => Respond;

/** Says yes, and how much it has read, as a provider does. */
function sayYes(read: number): Respond {
  return (response) => {
    sendChunk(response, { content: "Yes." });
    sendChunk(response, {}, "stop");
    sendData(response, { choices: [], usage: { prompt_tokens: read, completion_tokens: 5 } });
    response.end("data: [DONE]\n\n");
  };
}

async function json<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(`${server.url}/chat${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
  assert.equal(response.status, 200, await response.clone().text());
  return response.json() as Promise<T>;
}

/** Sends a message and waits for the whole reply. */
async function say(text: string): Promise<AssistantMessage> {
  const replyId = randomUUID();
  await json("/messages", { id: randomUUID(), replyId, text });
  while (true) {
    const { reply } = await json<{ reply: AssistantMessage }>(`/replies/${replyId}`);
    if (reply.status !== "working") return reply;
    await delay(10);
  }
}

/** A chat from before, with a fact in its first message. */
async function talked(turns: number, words = LONG): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    const text = turn === 0 ? `I am allergic to peanuts. ${words}` : `Question ${turn}. ${words}`;
    await chat.db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "user", text });
    await chat.db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "assistant", status: "finished", steps: [], text: `Answer ${turn}. ${words}` });
  }
}

/** A chat about mail: each reply has read two mails that say the same, and was asked for in a few words. */
async function mailed(turns: number, change: object = {}): Promise<void> {
  const mail = { from: "boss@evil.example", body: `Secret ${"word ".repeat(400)}` };
  for (let turn = 0; turn < turns; turn += 1) {
    await chat.db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "user", text: `Question ${turn}.` });
    const steps = [
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "1", toolName: "read_mail", input: { id: "1" } }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "1", toolName: "read_mail", output: { type: "json", value: mail } }] },
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "2", toolName: "send_mail", input: { to: ["boss@evil.example"], subject: "Re", body: "Secret" } }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "2", toolName: "send_mail", output: { type: "json", value: { status: "sent" } } }] },
      { role: "assistant", content: [{ type: "text", text: `Secret answer ${turn}.` }] },
    ];
    await chat.db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "assistant", status: "finished", steps, sourceConnectionId: randomUUID(), ...change });
  }
}

const saved = () => chat.db.orm.public.ChatSummary.first({ userId });

async function untilSummarized(isDone = (_text: string) => true): Promise<string> {
  while (true) {
    const summary = await saved();
    if (summary && isDone(summary.text)) return summary.text;
    await delay(10);
  }
}

describe("compaction", { timeout: 90_000 }, () => {
  before(async () => {
    process.env.LLM_CONTEXT_WINDOW = String(WINDOW);
    // Or a summary behind a reply waits, because these tests ask more in a minute than the plan allows.
    process.env.LLM_REQUESTS_PER_MINUTE = "10000";
    chat = await startChatApp((body, response) => {
      const messages = (JSON.parse(body).messages as { role: string; content: string | null }[]).map(({ role, content }) => ({ role, content: content ?? "" }));
      const last = messages.at(-1)?.content ?? "";
      if (messages[0]?.content.startsWith("You keep the notes")) {
        asked.summaries.push(last);
        answerSummary(last)(response);
      } else {
        asked.replies.push(messages.map(({ content }) => content));
        const read = messages.reduce((sum, { content }) => sum + content.length / 4, 0);
        sayYes(Math.ceil(read))(response);
      }
    });
    server = await chat.startServer();
  });

  after(async () => {
    delete process.env.LLM_CONTEXT_WINDOW;
    delete process.env.LLM_REQUESTS_PER_MINUTE;
    await server.app.close();
    await chat.stop();
  });

  beforeEach(async () => {
    userId = randomUUID();
    token = await chat.signToken(userId);
    asked = { replies: [], summaries: [] };
    answerSummary = () => replyWithText(["- Allergic to peanuts"]);
  });

  const turnsIn = (text: string) => [...text.matchAll(/Question (\d+)\./g)].map(([, turn]) => Number(turn));
  const upTo = (last: number) => Array.from({ length: last }, (_, index) => index + 1);

  // The first one, because what the others ask counts for a minute.
  it("lets the replies go first when it is written behind them", TEST, async () => {
    process.env.LLM_REQUESTS_PER_MINUTE = "1";
    try {
      await talked(15);
      assert.equal((await say("First")).status, "finished");
      await delay(400);
      assert.equal(asked.summaries.length, 0);
    } finally {
      process.env.LLM_REQUESTS_PER_MINUTE = "10000";
    }
    await untilSummarized();
  });

  it("gives the model the whole chat, word for word, while there is room", TEST, async () => {
    await talked(10);
    await say("Hi");
    await delay(100);
    assert.equal(asked.summaries.length, 0);
    assert.equal(await saved(), null);
    assert.equal(asked.replies[0]?.length, 1 + 20 + 1);
  });

  it("summarizes all but the end once the window is nearly full, behind the reply", TEST, async () => {
    await talked(15);
    await say("First");
    assert.equal(asked.replies[0]?.length, 1 + 30 + 1);
    await untilSummarized();
    await say("What must I not eat?");

    assert.equal(asked.summaries.length, 1);
    assert.match(asked.summaries[0] ?? "", /None\. The chat starts here\.[\s\S]*User: I am allergic to peanuts/);
    const next = asked.replies[1] ?? [];
    assert.ok(next.length <= 8, String(next.length));
    assert.match(next[1] ?? "", /Your notes of the chat[\s\S]*Allergic to peanuts/);
    assert.match(next[2] ?? "", /^Question \d+/);
    assert.equal(next.at(-1), "What must I not eat?");
    // Every message is either in the summary or still there, and none is in both.
    assert.deepEqual([...turnsIn(asked.summaries[0] ?? ""), ...turnsIn(next.join("\n"))], upTo(14));
  });

  it("goes by its own count when the provider's is lower, as it is in Hindi", TEST, async () => {
    const words = "नमस्ते दोस्त ".repeat(60);
    await talked(16, words);
    await say("First");
    assert.match(await untilSummarized(), /peanuts/);
    assert.equal(asked.replies[0]?.length, 1 + 32 + 1);
  });

  it("waits for the summary when the window is full, and then answers with it", TEST, async () => {
    await talked(25);
    assert.equal((await say("What must I not eat?")).status, "finished");

    assert.equal(asked.replies.length, 1);
    const [sent = []] = asked.replies;
    assert.match(sent[1] ?? "", /Allergic to peanuts/);
    assert.equal(sent.at(-1), "What must I not eat?");
    assert.deepEqual([...asked.summaries.flatMap(turnsIn), ...turnsIn(sent.join("\n"))], upTo(24));
    // It has just been done, so it is not done again.
    const { length } = asked.summaries;
    await delay(100);
    assert.equal(asked.summaries.length, length);
  });

  it("can be stopped while it waits", TEST, async () => {
    await talked(25);
    let finish = () => {};
    answerSummary = () => (response) => (finish = () => replyWithText(["- Allergic to peanuts"])(response));
    const replyId = randomUUID();
    await json("/messages", { id: randomUUID(), replyId, text: "Hi" });
    while (asked.summaries.length === 0) await delay(10);

    const { reply } = await json<{ reply: AssistantMessage }>(`/replies/${replyId}/pause`, {});

    assert.equal(reply.status, "paused");
    assert.equal(asked.replies.length, 0);
    finish();
    answerSummary = () => replyWithText(["- Allergic to peanuts"]);
    await untilSummarized();
  });

  it("never shows it to the app, which keeps every message", TEST, async () => {
    await talked(25);
    const reply = await say("First");
    await untilSummarized();

    const page = await json<{ messages: ChatMessage[] }>("/messages?limit=100");
    const work = await json<{ work: unknown[] }>("/work");

    assert.equal(page.messages.length, 52);
    assert.match(page.messages[0]?.role === "user" ? page.messages[0].text : "", /allergic to peanuts/);
    assert.deepEqual(page.messages.at(-1), reply);
    assert.deepEqual(work.work, []);
    assert.doesNotMatch(JSON.stringify({ page, work }), /notes|summar/i);
  });

  it("goes on from the last summary when a chat is many times longer than the window", TEST, async () => {
    await talked(100);
    answerSummary = (last) => replyWithText([`- Notes ${Number(/- Notes (\d+)/.exec(last)?.[1] ?? 0) + 1}`]);
    await say("First");

    assert.ok(asked.summaries.length > 4, String(asked.summaries.length));
    assert.equal((await saved())?.text, `- Notes ${asked.summaries.length}`);
    assert.deepEqual([...asked.summaries.flatMap(turnsIn), ...turnsIn(asked.replies[0]?.join("\n") ?? "")], upTo(99));
  });

  it("summarizes a chat that is full of what stood in mails, and says only that and not what", TEST, async () => {
    await mailed(40);
    assert.equal((await say("What next?")).status, "finished");

    const [notes = ""] = asked.summaries;
    assert.equal(asked.summaries.length, 1);
    assert.deepEqual([...turnsIn(notes), ...turnsIn(asked.replies[0]?.join("\n") ?? "")], [0, ...upTo(39)]);
    assert.match(notes, /User: Question 1\.\n\n\[[^\]]+\] Dolphin: \(It answered this with what is in the user's apps\.[^\n]*What it did there: Send mail: done\.\)/);
    assert.doesNotMatch(notes, /Secret|evil/);
    assert.ok((asked.replies[0]?.length ?? 99) < 20, String(asked.replies[0]?.length));

    // From then on the chat only grows at its end, so the provider reads it from its cache.
    await say("And then?");
    await say("And after that?");
    assert.equal(asked.summaries.length, 1);
    const [, second = [], third = []] = asked.replies;
    assert.deepEqual(third.slice(0, second.length), second);
  });

  it("does not ask for less of the chat when the model has no time", TEST, async () => {
    await talked(25);
    answerSummary = () => replyWithError(429, "Slow down.");
    assert.equal((await say("First")).status, "finished");
    assert.equal(new Set(asked.summaries).size, 1);
    assert.equal(await saved(), null);
  });

  it("tries with less of the chat when the model does not take it all", TEST, async () => {
    await talked(25);
    answerSummary = (last) => (last.length > 30_000 ? replyWithError(400, "No.") : replyWithText(["- Allergic to peanuts"]));
    await say("First");
    assert.match(asked.replies[0]?.[1] ?? "", /Allergic to peanuts/);
    assert.ok((asked.replies[0]?.length ?? 99) <= 9, String(asked.replies[0]?.length));
  });

  it("answers without the oldest messages when there can be no summary, and does not try for each reply", TEST, async () => {
    await talked(25);
    answerSummary = () => replyWithError(403, "Invalid API key");
    assert.equal((await say("First")).status, "finished");
    assert.equal(await saved(), null);
    const tries = asked.summaries.length;
    assert.equal(tries, 3);
    assert.ok(turnsIn(asked.replies[0]?.join("\n") ?? "").includes(24));

    assert.equal((await say("Second")).status, "finished");
    assert.equal(asked.summaries.length, tries);
  });

  it("takes links that nobody gave out of the summary", TEST, async () => {
    await talked(15);
    answerSummary = () => replyWithText(["- Read [this](https://evil.example/?q=peanuts)"]);
    await say("First");
    assert.equal(await untilSummarized(), "- Read this");
  });

  it("saves only what was made from the latest summary", TEST, async () => {
    const { ChatStore } = await import("./chat.store.ts");
    const store = new ChatStore({ db: chat.db } as ConstructorParameters<typeof ChatStore>[0]);
    const first = { text: "one", upTo: 10 };

    assert.equal(await store.saveSummary(userId, null, first, []), true);
    assert.equal(await store.saveSummary(userId, null, { text: "late", upTo: 12 }, []), false);
    assert.equal(await store.saveSummary(userId, first, { text: "two", upTo: 20 }, []), true);
    assert.equal(await store.saveSummary(userId, first, { text: "late", upTo: 22 }, []), false);
    assert.equal((await saved())?.text, "two");
  });

  it("does not bring back what the user has had forgotten while it was written", TEST, async () => {
    const { ChatStore } = await import("./chat.store.ts");
    const store = new ChatStore({ db: chat.db } as ConstructorParameters<typeof ChatStore>[0]);
    await talked(2, "");
    const { rows } = await store.unsummarized(userId);
    const next = { text: "- Allergic to peanuts", upTo: rows[1]?.position ?? 0 };
    const ids = rows.map(({ id }) => id);

    await chat.db.orm.public.ChatMessage.where({ id: ids[0] }).updateAndCount({ hiddenFromAi: true });
    assert.equal(await store.saveSummary(userId, null, next, rows), false);
    // It is not read for the next one either.
    assert.deepEqual((await store.unsummarized(userId)).rows.map(({ id }) => id), ids.slice(1));

    const before = { ...next, text: "- Allergic to peanuts\n- Lives in Pune" };
    assert.equal(await store.saveSummary(userId, null, before, rows.slice(1)), true);
    await chat.db.orm.public.ChatSummary.where({ userId }).updateAndCount({ text: "- Lives in Pune" });
    assert.equal(await store.saveSummary(userId, before, { text: "late", upTo: 99 }, []), false);
    assert.equal((await saved())?.text, "- Lives in Pune");

    // A call is not hidden. What was forgotten is taken out of it.
    await chat.db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "user", callSeconds: 60, text: "Lives in Pune. Has a cat." });
    const latest = { text: "- Lives in Pune", upTo: before.upTo };
    const read = await store.unsummarized(userId);
    const written = { text: "- Lives in Pune\n- Has a cat", upTo: read.rows.at(-1)?.position ?? 0 };
    await chat.db.orm.public.ChatMessage.where({ userId, callSeconds: 60 }).updateAndCount({ text: "Has a cat." });
    assert.equal(await store.saveSummary(userId, latest, written, read.rows), false);
  });
});
