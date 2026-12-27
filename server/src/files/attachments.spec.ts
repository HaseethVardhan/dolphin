import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { type ClientRequest, type IncomingMessage, request as openRequest, ServerResponse } from "node:http";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import type { AssistantMessage, UserMessage } from "../chat/chat-message.ts";
import { startBucket } from "../testing/bucket-server.ts";
import { startChatApp } from "../testing/chat-app.ts";
import { replyWithError, replyWithText } from "../testing/model-server.ts";
import { scanOf } from "../testing/pdf.ts";
import { dayOf } from "../usage/limits.ts";

/** The smallest there is, one white dot. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);
const TEST = { timeout: 15_000 };

interface ModelRequest {
  model: string;
  messages: { role: string; content: string | { type: string; image_url?: { url: string } }[] }[];
}

let chat: Awaited<ReturnType<typeof startChatApp>>;
let app: INestApplication;
let url: string;
let bucket: Awaited<ReturnType<typeof startBucket>>;
/** From before there was a bucket. */
let oldApp: INestApplication;
let token: string;
let userId: string;
let asked: ModelRequest[];
let looks: ModelRequest[];
let look: (response: ServerResponse) => void;

const seen = (text: string) => (response: ServerResponse) => {
  response.setHeader("content-type", "application/json");
  response.end(
    JSON.stringify({
      id: "look-1",
      object: "chat.completion",
      created: 0,
      model: "gemma4",
      choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
  );
};

function request(path: string, { as = token, ...options }: RequestInit & { as?: string } = {}) {
  return fetch(`${url}/chat${path}`, { ...options, headers: { authorization: `Bearer ${as}`, ...options.headers } });
}

const put = (id: string, name: string, body: Buffer | string, options: { as?: string; more?: string } = {}) =>
  request(`/attachments/${id}?name=${encodeURIComponent(name)}${options.more ?? ""}`, {
    method: "PUT",
    headers: { "content-type": "application/octet-stream" },
    body: typeof body === "string" ? body : new Uint8Array(body),
    ...options,
  });

const post = (body: object) =>
  request("/messages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function upload(name: string, body: Buffer | string): Promise<string> {
  const id = randomUUID();
  const response = await put(id, name, body);
  assert.equal(response.status, 200, await response.clone().text());
  return id;
}

async function send(text: string, attachmentIds: string[]) {
  const [id, replyId] = [randomUUID(), randomUUID()];
  const response = await post({ id, replyId, text, attachmentIds });
  assert.equal(response.status, 200, await response.clone().text());
  return { id, replyId, message: ((await response.json()) as { messages: UserMessage[] }).messages[0] };
}

async function ended(replyId: string): Promise<AssistantMessage> {
  while (true) {
    const { reply } = (await (await request(`/replies/${replyId}`)).json()) as { reply: AssistantMessage };
    if (reply.status !== "working") return reply;
    await delay(20);
  }
}

const rowOf = (id: string) => chat.db.orm.public.Attachment.where({ id }).first();

const keyOf = (id: string) => `${userId}/${id}`;

async function tidy(): Promise<void> {
  const { AttachmentService } = await import("./attachment.service.ts");
  await app.get(AttachmentService, { strict: false }).tidy();
}

/** As if it had been deleted a while ago. */
const letTimePass = () =>
  chat.db.orm.public.Attachment.where({ userId })
    .where((a) => a.deletedAt.isNotNull())
    .updateAndCount({ deletedAt: new Date(Date.now() - 3 * 60_000) });

const usedOf = async (kind: string) => (await chat.db.orm.public.Usage.first({ userId, day: dayOf(), kind }))?.used ?? 0;

async function writeUsage(): Promise<void> {
  const { UsageService } = await import("../usage/usage.service.ts");
  await app.get(UsageService, { strict: false }).write();
}

/** Begins an upload, and leaves it to the test when its bytes come. */
function begin(id: string, size: number, to = url): ClientRequest {
  const started = openRequest(`${to}/chat/attachments/${id}?name=a.txt`, {
    method: "PUT",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream", "content-length": size },
  });
  started.on("error", () => {});
  started.flushHeaders();
  return started;
}

async function answerTo(started: ClientRequest): Promise<{ status?: number; body: { code?: string; message?: string; limit?: object } }> {
  const [response] = (await once(started, "response")) as [IncomingMessage];
  let body = "";
  for await (const chunk of response) body += chunk;
  return { status: response.statusCode, body: JSON.parse(body) };
}

/** Stands in for the part of Sarvam that reads scans. `status` is what it says of a job. */
function readScansAs(answers: { start?: number; status: () => string }) {
  const started: string[] = [];
  const real = globalThis.fetch;
  const patched = mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const address = String(input instanceof Request ? input.url : input);
    if (!address.startsWith("https://api.sarvam.ai/doc-ai/")) return real(input, init);
    init?.signal?.throwIfAborted();
    if (address.endsWith("/parse")) {
      if (answers.start) return new Response("", { status: answers.start });
      started.push(`job-${started.length + 1}`);
      return Response.json({ job_id: started.at(-1) });
    }
    if (address.endsWith("/status")) return Response.json({ status: answers.status() });
    return Response.json({ documents: [{ pages: [{ page_num: 1, blocks: [{ text: "Aadhaar of Ravi" }] }, { page_num: 2, blocks: [] }] }] });
  });
  process.env.SARVAM_API_KEY = "test-key";
  return {
    started,
    stop: () => {
      delete process.env.SARVAM_API_KEY;
      patched.mock.restore();
    },
  };
}

const lastWords = () => String(asked.at(-1)?.messages.at(-1)?.content);

describe("attachments", { timeout: 60_000 }, () => {
  before(async () => {
    chat = await startChatApp((body, response) => {
      const received = JSON.parse(body) as ModelRequest;
      if (received.model === "gemma4") {
        looks.push(received);
        look(response);
      } else {
        asked.push(received);
        replyWithText(["Done."])(response);
      }
    });
    ({ app: oldApp } = await chat.startServer());
    bucket = await startBucket();
    ({ app, url } = await chat.startServer());
  });

  after(async () => {
    await Promise.all([app.close(), oldApp.close()]);
    await chat.stop();
    bucket.stop();
  });

  afterEach(() => {
    for (const name of ["FILES_PER_DAY", "FILE_MB_PER_DAY", "SCANNED_PAGES_PER_DAY", "STORAGE_MB_PER_USER", "RUPEES_PER_DAY"]) delete process.env[name];
  });

  beforeEach(async () => {
    asked = [];
    looks = [];
    look = seen("A white dot.");
    userId = randomUUID();
    token = await chat.signToken(userId);
  });

  it("sends files with a message, and tells the model what is in them", TEST, async () => {
    const id = randomUUID();
    const sent = (await (await put(id, "फोटो.png", PNG, { more: "&width=30&height=20" })).json()) as object;
    const picture = { id, name: "फोटो.png", kind: "image", size: PNG.length, width: 30, height: 20 };
    assert.deepEqual(sent, { attachment: picture });
    const list = await upload("list.csv", "name,city\nRavi,Pune");

    const { replyId, message } = await send("Who is this?", [list, id]);
    assert.deepEqual(message?.attachments?.map(({ name }) => name), ["list.csv", "फोटो.png"]);
    assert.equal((await ended(replyId)).status, "finished");

    assert.match(lastWords(), /^Who is this\?[\s\S]*File 1: list\.csv[\s\S]*Ravi,Pune[\s\S]*Picture 2: फोटो\.png[\s\S]*A white dot\./);
    const parts = looks[0]?.messages.at(-1)?.content;
    assert.ok(Array.isArray(parts));
    assert.equal(parts[0]?.image_url?.url, `data:image/png;base64,${PNG.toString("base64")}`);

    const { messages } = (await (await request("/messages")).json()) as { messages: UserMessage[] };
    assert.deepEqual(messages[0], message);
    assert.ok(!JSON.stringify(messages).includes("Pune"));

    // The next message still knows them, and nothing is read twice.
    await ended((await send("And now?", [])).replyId);
    assert.match(JSON.stringify(asked.at(-1)?.messages), /Ravi,Pune/);
    assert.equal(looks.length, 1);
  });

  it("takes a file without any words, and gives it back", TEST, async () => {
    const id = await upload("a.png", PNG);
    const { replyId, message } = await send("  ", [id]);
    assert.equal(message?.text, "");
    await ended(replyId);

    const response = await request(`/attachments/${id}`);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
  });

  it("does nothing twice", TEST, async () => {
    const id = randomUUID();
    const answers = await Promise.all([put(id, "a.txt", "one"), put(id, "a.txt", "one")]);
    assert.deepEqual(answers.map(({ status }) => status), [200, 200]);
    const message = { id: randomUUID(), replyId: randomUUID(), text: "", attachmentIds: [id] };
    const [first, second] = [await post(message), await post(message)];
    assert.deepEqual([first.status, second.status], [200, 200]);
    await ended(message.replyId);
    assert.equal(asked.length, 1);
    // It belongs to that message now.
    assert.equal((await post({ ...message, id: randomUUID(), replyId: randomUUID() })).status, 409);
  });

  it("keeps the files of each user apart", TEST, async () => {
    const id = await upload("secret.txt", "mine");
    const other = await chat.signToken(randomUUID());
    assert.equal((await request(`/attachments/${id}`, { as: other })).status, 404);
    assert.equal((await put(id, "x.txt", "theirs", { as: other })).status, 409);
    await request(`/attachments/${id}`, { method: "DELETE", as: other });
    assert.equal(await (await request(`/attachments/${id}`)).text(), "mine");
    token = other;
    assert.equal((await post({ id: randomUUID(), replyId: randomUUID(), text: "Hi", attachmentIds: [id] })).status, 409);
    const { messages } = (await (await request("/messages")).json()) as { messages: unknown[] };
    assert.deepEqual(messages, []);
  });

  it("refuses what it cannot take", TEST, async () => {
    assert.equal((await put(randomUUID(), "a.mp4", Buffer.from([0, 0, 0, 24, 102]))).status, 415);
    assert.equal((await put(randomUUID(), "a.txt", "")).status, 400);
    assert.equal((await put("no-id", "a.txt", "a")).status, 400);
    assert.equal((await post({ id: randomUUID(), replyId: randomUUID(), text: " " })).status, 400);
    const tooMany = Array.from({ length: 11 }, () => randomUUID());
    assert.equal((await post({ id: randomUUID(), replyId: randomUUID(), text: "a", attachmentIds: tooMany })).status, 400);
    const tooLarge = await put(randomUUID(), "a.txt", Buffer.alloc(20 * 1024 * 1024 + 1, "a")).catch(() => null);
    // The server may hang up while the app still sends.
    assert.ok(tooLarge === null || tooLarge.status === 413);
  });

  it("deletes a file that is taken away again, but none that was sent", TEST, async () => {
    const [draft, sent] = [await upload("a.txt", "one"), await upload("b.txt", "two")];
    await ended((await send("", [sent])).replyId);
    for (const id of [draft, sent]) assert.equal((await request(`/attachments/${id}`, { method: "DELETE" })).status, 204);
    assert.equal((await request(`/attachments/${draft}`)).status, 404);
    assert.equal((await request(`/attachments/${sent}`)).status, 200);
  });

  it("deletes what was never sent after three days, also when nobody sends anything", TEST, async () => {
    const [old, waiting] = [await upload("a.txt", "one"), await upload("b.txt", "two")];
    const daysAgo = (id: string, days: number) =>
      chat.db.orm.public.Attachment.where({ id }).updateAndCount({ createdAt: new Date(Date.now() - days * 24 * 3_600_000) });
    await daysAgo(old, 3.1);
    // Its message was refused, because the day was used up, and can still go.
    await daysAgo(waiting, 2.9);
    await tidy();
    assert.equal((await request(`/attachments/${old}`)).status, 404);
    assert.equal((await request(`/attachments/${waiting}`)).status, 200);
  });

  it("tells the model when a file cannot be read", TEST, async () => {
    look = replyWithError(400, "No such model");
    const id = await upload("a.png", PNG);
    assert.equal((await ended((await send("What is it?", [id])).replyId)).status, "finished");
    assert.match(lastWords(), /could not be read/);
  });

  it("tries a picture again whose time was up while it waited for the model", TEST, async () => {
    const inTime = AbortSignal.timeout.bind(AbortSignal);
    const patience = mock.method(AbortSignal, "timeout", (ms: number) => inTime(ms === 60_000 ? 200 : ms));
    look = (response) => {
      response.writeHead(503, { "content-type": "application/json", "retry-after-ms": "5000" });
      response.end(JSON.stringify({ error: { message: "Overloaded" } }));
    };
    const { replyId } = await send("What is it?", [await upload("a.png", PNG)]);
    const failed = await ended(replyId);
    patience.mock.restore();
    assert.deepEqual([failed.status, failed.failure], ["failed", "unavailable"]);

    look = seen("A white dot.");
    await request(`/replies/${replyId}/resume`, { method: "POST" });
    assert.equal((await ended(replyId)).status, "finished");
    assert.match(lastWords(), /A white dot\./);
  });

  it("starts to read nothing for a reply that was stopped", TEST, async () => {
    look = replyWithError(503, "Overloaded");
    const id = await upload("a.png", PNG);
    while (looks.length < 3) await delay(10);
    await delay(100);
    const row = { id: randomUUID(), userId, role: "user", attachments: [{ id }] };
    const { AttachmentService } = await import("./attachment.service.ts");
    const service = app.get(AttachmentService, { strict: false });
    await assert.rejects(service.readAll([row] as never, AbortSignal.abort()));
    await delay(100);
    assert.equal(looks.length, 3);
  });

  it("fails a reply whose picture cannot be seen right now, and sees it when asked again", TEST, async () => {
    look = replyWithError(503, "Overloaded");
    const id = await upload("a.png", PNG);
    const { replyId } = await send("What is it?", [id]);
    const failed = await ended(replyId);
    assert.deepEqual([failed.status, failed.failure], ["failed", "unavailable"]);
    assert.equal(asked.length, 0);

    look = seen("A white dot.");
    await request(`/replies/${replyId}/resume`, { method: "POST" });
    assert.equal((await ended(replyId)).status, "finished");
    assert.match(lastWords(), /A white dot\./);
  });

  it("keeps a file in the bucket and not in Postgres", TEST, async () => {
    const id = await upload("a.png", PNG);
    assert.deepEqual(bucket.files.get(keyOf(id)), PNG);
    const row = await rowOf(id);
    assert.deepEqual([row?.place, row?.bytes], ["bucket", null]);
  });

  it("moves the files from before there was a bucket, and gives them back before and after", TEST, async () => {
    const id = randomUUID();
    await fetch(`${await oldApp.getUrl()}/chat/attachments/${id}?name=a.png`, {
      method: "PUT",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
      body: new Uint8Array(PNG),
    });
    const { replyId } = await send("What is it?", [id]);
    await ended(replyId);
    const read = async () => Buffer.from(await (await request(`/attachments/${id}`)).arrayBuffer());
    assert.equal((await rowOf(id))?.place, "database");
    assert.deepEqual(await read(), PNG);

    bucket.state.isDown = true;
    await tidy();
    bucket.state.isDown = false;
    assert.equal((await rowOf(id))?.place, "database");
    assert.deepEqual(await read(), PNG);

    await tidy();
    const row = await rowOf(id);
    assert.deepEqual([row?.place, row?.bytes], ["bucket", null]);
    assert.deepEqual(bucket.files.get(keyOf(id)), PNG);
    assert.deepEqual(await read(), PNG);
  });

  it("takes a file again that the bucket did not get, and lets no message have it before", TEST, async () => {
    const id = randomUUID();
    bucket.state.isDown = true;
    assert.equal((await put(id, "a.txt", "one")).status, 503);
    bucket.state.isDown = false;
    assert.equal((await request(`/attachments/${id}`)).status, 404);
    assert.equal((await post({ id: randomUUID(), replyId: randomUUID(), text: "", attachmentIds: [id] })).status, 409);
    assert.equal((await put(id, "a.txt", "one")).status, 200);
    assert.equal(await (await request(`/attachments/${id}`)).text(), "one");
  });

  it("keeps a file that arrives days after the first try", TEST, async () => {
    const id = randomUUID();
    bucket.state.isDown = true;
    await put(id, "a.txt", "one");
    bucket.state.isDown = false;
    await chat.db.orm.public.Attachment.where({ id }).updateAndCount({ createdAt: new Date(Date.now() - 80 * 3_600_000) });
    assert.equal((await put(id, "a.txt", "one")).status, 200);
    await tidy();
    await ended((await send("What is it?", [id])).replyId);
    assert.equal(await (await request(`/attachments/${id}`)).text(), "one");
  });

  it("finds a file again whose id was sent in capital letters", TEST, async () => {
    const id = randomUUID();
    assert.equal((await put(id.toUpperCase(), "a.txt", "one")).status, 200);
    assert.ok(bucket.files.has(keyOf(id)));
    assert.equal(await (await request(`/attachments/${id}`)).text(), "one");
  });

  it("does not take a bucket that is down for a file that is gone", TEST, async () => {
    const id = await upload("a.txt", "one");
    bucket.state.isDown = true;
    const { status } = await request(`/attachments/${id}`);
    bucket.state.isDown = false;
    assert.ok(status >= 500);
    assert.equal(await (await request(`/attachments/${id}`)).text(), "one");
  });

  it("takes a deleted file out of the bucket, also when that fails at first", TEST, async () => {
    const id = await upload("a.txt", "one");
    await request(`/attachments/${id}`, { method: "DELETE" });
    const row = await rowOf(id);
    assert.deepEqual([row?.name, row?.contents], ["", null]);
    await letTimePass();
    bucket.state.isDown = true;
    await tidy();
    bucket.state.isDown = false;
    assert.ok(bucket.files.has(keyOf(id)));
    await tidy();
    assert.ok(!bucket.files.has(keyOf(id)));
    assert.equal(await rowOf(id), null);
  });

  it("leaves nothing in the bucket of a file that was deleted on its way there", TEST, async () => {
    const id = randomUUID();
    bucket.state.beforePut = async () => {
      await request(`/attachments/${id}`, { method: "DELETE" });
      await tidy();
    };
    await put(id, "a.txt", "one");
    bucket.state.beforePut = async () => {};
    assert.equal((await request(`/attachments/${id}`)).status, 404);
    await letTimePass();
    await tidy();
    assert.ok(!bucket.files.has(keyOf(id)));
    assert.equal(await rowOf(id), null);
  });

  it("deletes all files when the user deletes everything", TEST, async () => {
    const [draft, sent] = [await upload("a.txt", "one"), await upload("b.txt", "two")];
    await ended((await send("", [sent])).replyId);
    const { MemoryStore } = await import("../memory/memory.store.ts");
    await app.get(MemoryStore, { strict: false }).deleteAllUserData(userId);
    for (const id of [draft, sent]) assert.equal((await request(`/attachments/${id}`)).status, 404);
    await letTimePass();
    await tidy();
    for (const id of [draft, sent]) {
      assert.ok(!bucket.files.has(keyOf(id)));
      assert.equal(await rowOf(id), null);
    }
  });

  it("counts files however they are sent, and also those that are deleted", TEST, async () => {
    process.env.FILES_PER_DAY = "4";
    for (let count = 0; count < 2; count += 1) {
      const id = await upload("a.png", PNG);
      await request(`/attachments/${id}`, { method: "DELETE" });
    }
    const answers = await Promise.all(Array.from({ length: 10 }, () => put(randomUUID(), "a.txt", "one")));
    assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 200, ...Array(8).fill(429)]);
    const { MemoryStore } = await import("../memory/memory.store.ts");
    await app.get(MemoryStore, { strict: false }).deleteAllUserData(userId);
    const refused = await put(randomUUID(), "a.txt", "one");
    assert.equal(refused.status, 429);
    const { code, limit } = (await refused.json()) as { code: string; limit: { kind: string; most: number } };
    assert.deepEqual([code, limit.kind, limit.most], ["limit_reached", "files", 4]);
  });

  it("counts a file once, however often it is sent, and not at all when the bucket is away", TEST, async () => {
    const id = randomUUID();
    bucket.state.isDown = true;
    assert.equal((await put(id, "a.txt", "one")).status, 503);
    bucket.state.isDown = false;
    assert.deepEqual([await usedOf("files"), await usedOf("fileBytes")], [0, 0]);
    await Promise.all([put(id, "a.txt", "one"), put(id, "a.txt", "one"), put(id, "a.txt", "one")]);
    assert.equal((await put(id, "a.txt", "one")).status, 200);
    assert.deepEqual([await usedOf("files"), await usedOf("fileBytes")], [1, 3]);
    // One that is here already is not refused, also when nothing is left.
    process.env.FILES_PER_DAY = "1";
    assert.equal((await put(id, "a.txt", "one")).status, 200);
  });

  it("refuses a file before any of it is sent", TEST, async () => {
    const tooLarge = await answerTo(begin(randomUUID(), 20 * 1024 * 1024 + 1));
    assert.deepEqual([tooLarge.status, tooLarge.body.code], [413, "too_large"]);
    assert.match(tooLarge.body.message ?? "", /up to 20 MB/);

    process.env.FILE_MB_PER_DAY = "1";
    const tooMuch = await answerTo(begin(randomUUID(), 1_100_000));
    assert.deepEqual([tooMuch.status, tooMuch.body.code], [429, "limit_reached"]);

    process.env.RUPEES_PER_DAY = "0";
    assert.equal((await answerTo(begin(randomUUID(), 10))).status, 429);
    assert.equal(await usedOf("files"), 0);
  });

  it("takes only small files into Postgres", TEST, async () => {
    const { status, body } = await answerTo(begin(randomUUID(), 2 * 1024 * 1024 + 1, await oldApp.getUrl()));
    assert.equal(status, 413);
    assert.match(body.message ?? "", /up to 2 MB/);
  });

  it("keeps no more than a user may, until they delete old files", TEST, async () => {
    process.env.STORAGE_MB_PER_USER = "1";
    const half = Buffer.alloc(600_000, "a");
    const [first, draft] = [await upload("a.txt", half), await upload("b.txt", "a draft")];
    await ended((await send("Look at this", [first])).replyId);
    const id = randomUUID();
    const refused = await put(id, "c.txt", half);
    assert.equal(refused.status, 429);
    assert.deepEqual(((await refused.json()) as { limit: object }).limit, { kind: "storage", most: 1, used: 1, resetsAt: null });

    const remove = async (before: Date, as = token) => (await request(`/attachments?before=${before.toISOString()}`, { method: "DELETE", as })).json();
    assert.deepEqual(await remove(new Date(Date.now() - 60_000)), { deleted: 0, bytes: 0 });
    assert.deepEqual(await remove(new Date(), await chat.signToken(randomUUID())), { deleted: 0, bytes: 0 });
    assert.deepEqual(await remove(new Date()), { deleted: 1, bytes: 600_000 });
    assert.equal((await request("/attachments?before=yesterday", { method: "DELETE" })).status, 400);
    assert.equal((await request(`/attachments/${first}`)).status, 404);
    assert.equal((await request(`/attachments/${draft}`)).status, 200);
    assert.equal((await put(id, "c.txt", half)).status, 200);

    // Dolphin still knows what was in it, and the chat that there was a file.
    await ended((await send("What did it say?", [])).replyId);
    assert.match(JSON.stringify(asked.at(-1)?.messages), /aaaaaaaaaa/);
    const { messages } = (await (await request("/messages")).json()) as { messages: UserMessage[] };
    assert.equal(messages[0]?.attachments?.[0]?.name, "a.txt");
  });

  it("has only two files of a user in memory at a time, and the others wait", TEST, async () => {
    const slow = [begin(randomUUID(), 4), begin(randomUUID(), 4)];
    for (const one of slow) one.write("one");
    await delay(200);
    let isThere = false;
    const third = put(randomUUID(), "c.txt", "three").then(({ status }) => {
      isThere = true;
      return status;
    });
    await delay(200);
    assert.equal(isThere, false);
    const other = await chat.signToken(randomUUID());
    assert.equal((await put(randomUUID(), "d.txt", "four", { as: other })).status, 200);
    slow[0]?.end("!");
    assert.equal((await answerTo(slow[0] as ClientRequest)).status, 200);
    assert.equal(await third, 200);
    // One that is given up in the middle makes room too.
    slow[1]?.destroy();
    assert.deepEqual((await Promise.all([1, 2, 3].map(() => put(randomUUID(), "e.txt", "five")))).map(({ status }) => status), [200, 200, 200]);
  });

  it("passes a file on while it comes, and gives up on who does not take it", TEST, async () => {
    const id = await upload("a.txt", Buffer.alloc(5_000_000, "a"));
    let goOn = () => {};
    bucket.state.beforeRest = () => new Promise((resolve) => (goOn = resolve));
    const response = await request(`/attachments/${id}`);
    assert.equal(response.headers.get("content-length"), "5000000");
    const reader = response.body?.getReader();
    assert.ok(((await reader?.read())?.value?.length ?? 0) > 0);
    goOn();
    let length = 1_000;
    for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) length += next.value.length;
    assert.equal(length, 5_000_000);
    bucket.state.beforeRest = async () => {};

    const wait = ServerResponse.prototype.setTimeout;
    const patience = mock.method(ServerResponse.prototype, "setTimeout", function (this: ServerResponse, ms: number, then?: () => void) {
      return wait.call(this, Math.min(ms, 300), then);
    });
    const [stuck] = (await once(openRequest(`${url}/chat/attachments/${id}`, { headers: { authorization: `Bearer ${token}` } }).end(), "response")) as [IncomingMessage];
    stuck.pause();
    await delay(1_000);
    patience.mock.restore();
    await assert.rejects(async () => {
      for await (const _ of stuck);
    }, /aborted/);
  });

  it("does not send a picture again that the browser has", TEST, async () => {
    const id = await upload("a.png", PNG);
    const { headers } = await request(`/attachments/${id}`);
    assert.equal(headers.get("cache-control"), "private, max-age=604800, immutable");
    // The token changes every hour, and the browser would load all pictures again.
    assert.doesNotMatch(headers.get("vary") ?? "", /authorization/i);
    const etag = headers.get("etag") ?? "";
    bucket.state.isDown = true;
    const again = await request(`/attachments/${id}`, { headers: { "if-none-match": etag } });
    bucket.state.isDown = false;
    assert.equal(again.status, 304);
    const other = await chat.signToken(randomUUID());
    assert.equal((await request(`/attachments/${id}`, { headers: { "if-none-match": etag }, as: other })).status, 404);
  });

  it("says when an Office file is locked or too old", TEST, async () => {
    const locked = await put(randomUUID(), "offer.docx", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]));
    assert.equal(locked.status, 415);
    assert.equal(((await locked.json()) as { code: string }).code, "old_or_locked");
  });

  it("looks at two photos of a user at a time, and counts what that costs", TEST, async () => {
    let atOnce = 0;
    let most = 0;
    look = (response) => {
      atOnce += 1;
      most = Math.max(most, atOnce);
      setTimeout(() => {
        atOnce -= 1;
        seen("A white dot.")(response);
      }, 60);
    };
    const ids = await Promise.all(Array.from({ length: 6 }, () => upload("a.png", PNG)));
    await ended((await send("What are these?", ids)).replyId);
    assert.equal(looks.length, 6);
    assert.equal(most, 2);
    await writeUsage();
    assert.ok((await usedOf("cost")) >= 6 * (35 + 90));
  });

  it("reads a scan, and counts its pages", TEST, async () => {
    const scans = readScansAs({ status: () => "completed" });
    const id = await upload("aadhaar.pdf", scanOf(2));
    assert.equal((await ended((await send("Whose is it?", [id])).replyId)).status, "finished");
    scans.stop();
    assert.match(lastWords(), /\[Page 1\]\nAadhaar of Ravi[\s\S]*\[Page 2\]/);
    assert.equal(await usedOf("scannedPages"), 2);
    await writeUsage();
    assert.ok((await usedOf("cost")) >= 2 * 500_000);
  });

  it("pays once for a scan that takes too long, and goes on with it the next time", TEST, async () => {
    const inTime = AbortSignal.timeout.bind(AbortSignal);
    const patience = mock.method(AbortSignal, "timeout", (ms: number) => inTime(ms === 120_000 ? 200 : ms));
    let status = "running";
    const scans = readScansAs({ status: () => status });
    const { replyId } = await send("Whose is it?", [await upload("aadhaar.pdf", scanOf(2))]);
    assert.deepEqual([(await ended(replyId)).failure], ["unavailable"]);

    status = "completed";
    await request(`/replies/${replyId}/resume`, { method: "POST" });
    assert.equal((await ended(replyId)).status, "finished");
    patience.mock.restore();
    scans.stop();
    assert.match(lastWords(), /Aadhaar of Ravi/);
    assert.equal(scans.started.length, 1);
    assert.equal(await usedOf("scannedPages"), 2);
  });

  it("gives back the pages of a scan that nobody has read", TEST, async () => {
    const scans = readScansAs({ start: 503, status: () => "" });
    const { replyId } = await send("Whose is it?", [await upload("aadhaar.pdf", scanOf(2))]);
    assert.equal((await ended(replyId)).failure, "unavailable");
    scans.stop();
    assert.equal(await usedOf("scannedPages"), 0);
  });

  it("opens a scan again the next day when no pages were left", TEST, async () => {
    process.env.SCANNED_PAGES_PER_DAY = "1";
    const scans = readScansAs({ status: () => "completed" });
    const id = await upload("aadhaar.pdf", scanOf(2));
    assert.equal((await ended((await send("Whose is it?", [id])).replyId)).status, "finished");
    assert.match(lastWords(), /as many scanned pages as one day allows/);
    process.env.SCANNED_PAGES_PER_DAY = "10";
    await ended((await send("And now?", [])).replyId);
    assert.equal(scans.started.length, 0);

    const { contents } = (await rowOf(id)) as { contents: object };
    await chat.db.orm.public.Attachment.where({ id }).updateAndCount({ contents: { ...contents, day: "2026-01-01" } });
    await ended((await send("And today?", [])).replyId);
    scans.stop();
    assert.match(JSON.stringify(asked.at(-1)?.messages), /Aadhaar of Ravi/);
  });

  it("does not start with wrong settings of a bucket", async () => {
    const { openBucket } = await import("./bucket.ts");
    const key = process.env.R2_SECRET_ACCESS_KEY;
    process.env.R2_SECRET_ACCESS_KEY = "";
    assert.throws(openBucket, /R2_SECRET_ACCESS_KEY/);
    process.env.R2_SECRET_ACCESS_KEY = key;
    const endpoint = process.env.R2_ENDPOINT;
    process.env.R2_ENDPOINT = `${endpoint}/files`;
    assert.throws(openBucket, /without the name of the bucket/);
    process.env.R2_ENDPOINT = endpoint;
  });
});
