import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";

import type { INestApplication } from "@nestjs/common";

import { startChatApp } from "../testing/chat-app.ts";
import { startComposio } from "../testing/composio-server.ts";
import { replyWithText } from "../testing/model-server.ts";
import { dayOf } from "../usage/limits.ts";

const TEST = { timeout: 20_000 };
const APP = "http://localhost:8081/connections";

describe("deleting everything", () => {
  let chat: Awaited<ReturnType<typeof startChatApp>>;
  let composio: Awaited<ReturnType<typeof startComposio>>;
  let app: INestApplication;
  let url: string;
  let deletion: import("./deletion.service.ts").DeletionService;
  let memory: import("../memory/memory.service.ts").MemoryService;
  let userId: string;
  let token: string;

  before(async () => {
    chat = await startChatApp(
      (_, response) => replyWithText(["Done."])(response),
      () => ({ semantic: [{ action: "add", key: "health", content: "Has diabetes" }] }),
    );
    composio = await startComposio();
    ({ app, url } = await chat.startServer());
    const { DeletionService } = await import("./deletion.service.ts");
    const { MemoryService } = await import("../memory/memory.service.ts");
    deletion = app.get(DeletionService, { strict: false });
    memory = app.get(MemoryService, { strict: false });
  });
  after(async () => {
    await app.close();
    composio.stop();
    await chat.stop();
  });
  beforeEach(async () => {
    process.env.NODE_ENV = "development";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
    userId = randomUUID();
    token = await chat.signToken(userId);
    composio.isAway = false;
    composio.accounts.clear();
    composio.revoked.length = 0;
    chat.signInAdmin.isDown = false;
    chat.signInAdmin.requests.length = 0;
  });
  afterEach(() => {
    delete process.env.NODE_ENV;
    delete process.env.SUPABASE_SECRET_KEY;
  });

  const ask = async (method: string, path: string, body?: object) => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };

  /** Agrees to an app. Only a user who comes back has it connected. */
  async function agree(id: string, comesBack: boolean) {
    const { body } = await ask("POST", `/connectors/${id}/start`, { returnUrl: APP });
    const back = await fetch(body.url, { redirect: "manual" });
    const attempt = new URL(back.headers.get("location") ?? "").searchParams.get("attempt");
    if (comesBack) assert.equal((await ask("POST", "/connectors/complete", { attempt })).status, 200);
  }

  /** The rows that say something of the user, by table. */
  async function left(): Promise<string[]> {
    const { orm } = chat.db;
    const mine = { userId };
    const counts = {
      messages: (await orm.public.ChatMessage.where(mine).all()).length,
      memories: (await orm.public.Memory.where(mine).all()).length,
      reminders: (await orm.public.Reminder.where(mine).all()).length,
      connections: (await orm.public.ConnectorConnection.where(mine).all()).length,
      attempts: (await orm.public.ConnectionAttempt.where(mine).all()).length,
      log: (await orm.public.AuditLogEntry.where(mine).all()).length,
      reports: (await orm.public.ReportedReply.where(mine).all()).length,
      profiles: (await orm.public.UserProfile.where({ id: userId }).all()).length,
      days: (await orm.public.Usage.where(mine).all()).filter(({ day }) => day !== dayOf()).length,
    };
    return Object.entries(counts).flatMap(([name, count]) => (count > 0 ? [name] : []));
  }

  async function fill() {
    const { orm } = chat.db;
    await ask("GET", "/auth/me");
    await agree("gmail", true);
    await agree("google_calendar", false);
    await orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "user", text: "Hello" });
    await orm.public.AuditLogEntry.create({ id: randomUUID(), userId, connectorId: "gmail", action: "send", targetIds: [], result: "completed" });
    await orm.public.ReportedReply.create({ replyId: randomUUID(), userId, reason: "other" });
    await orm.public.Usage.create({ userId, day: "2026-01-01", kind: "replies", used: 3 });
    await orm.public.Usage.create({ userId, day: dayOf(), kind: "files", used: 3 });
    const { memoryAccess } = await memory.prepareReplyContext(userId);
    await memoryAccess.remember({ type: "prospective", content: "Take the tablet", dueAt: "2030-01-01T10:00:00Z" });
    assert.equal((await left()).length, 9);
    assert.equal(composio.accounts.size, 2);
  }
  const rowOf = () => chat.db.orm.public.AccountDeletion.first({ userId });

  it("leaves nothing of the data, disconnects the apps, and gives no day back", TEST, async () => {
    await fill();
    const { status, body } = await ask("DELETE", "/memory/account");
    assert.deepEqual([status, body], [202, { deleted: true }]);
    assert.deepEqual(await left(), []);
    await deletion.whenDone();
    assert.equal(composio.accounts.size, 0);
    assert.equal(composio.revoked.length, 2);
    assert.notEqual((await rowOf())?.doneAt, null);
    assert.deepEqual(chat.signInAdmin.requests, []);
    // They can go on with an empty Dolphin, and with what is left of the day.
    assert.deepEqual((await ask("GET", "/chat/messages")).body.messages, []);
    const today = (await ask("GET", "/usage")).body.today as { kind: string; used: number }[];
    assert.equal(today.find(({ kind }) => kind === "files")?.used, 3);
  });

  it("does not wait for a service that is away, and tries again until it has worked", TEST, async () => {
    await fill();
    composio.isAway = true;
    assert.equal((await ask("DELETE", "/memory/account")).status, 202);
    assert.deepEqual(await left(), []);
    await deletion.whenDone();
    const waiting = await rowOf();
    assert.equal(waiting?.doneAt, null);
    assert.equal(waiting?.vendorConnectionIds.length, 2);
    // Not at once, and longer each time.
    await deletion.look();
    assert.equal((await rowOf())?.tries, 1);

    composio.isAway = false;
    await deletion.look(new Date(Date.now() + 2 * 60_000));
    assert.equal(composio.accounts.size, 0);
    assert.notEqual((await rowOf())?.doneAt, null);
    // The row is gone a day later.
    await deletion.look(new Date(Date.now() + 25 * 60 * 60_000));
    assert.equal(await rowOf(), null);
  });

  it("empties the index later when that is away, and puts what is new in there again", TEST, async () => {
    await fill();
    const { PineconeService } = await import("../memory/pinecone.service.ts");
    const pinecone = app.get(PineconeService, { strict: false });
    const answers = [false, true];
    let emptied = 0;
    pinecone.deleteUserNamespace = async () => {
      emptied += 1;
      return answers.shift() ?? true;
    };
    composio.isAway = true;
    await ask("DELETE", "/memory/account");
    await deletion.whenDone();
    // They go on at once, and this is in the index by now.
    const id = randomUUID();
    await chat.db.orm.public.Memory.create({ id, userId, type: "semantic", content: "Has a cat", data: {}, sourceMessageIds: [], needsIndexing: false });
    for (const minutes of [2, 10]) await deletion.look(new Date(Date.now() + minutes * 60_000));
    assert.equal((await chat.db.orm.public.Memory.first({ id }))?.needsIndexing, true);
    // Once is enough, however long something else takes.
    assert.equal(emptied, 2);
    assert.equal((await rowOf())?.doneAt, null);
  });

  it("deletes the sign-in with the account, also when that takes a second try", TEST, async () => {
    await fill();
    chat.signInAdmin.isDown = true;
    assert.deepEqual(await ask("DELETE", "/account"), { status: 202, body: { deleted: true } });
    assert.deepEqual(await left(), []);
    await deletion.whenDone();
    const { LockedOut } = await import("../auth/locked-out.ts");
    assert.equal(app.get(LockedOut, { strict: false }).whyOf(userId), "deleted");
    assert.equal((await rowOf())?.doneAt, null);

    chat.signInAdmin.isDown = false;
    // What was still on its way when they left goes too.
    await chat.db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "user", text: "Late" });
    await deletion.look(new Date(Date.now() + 2 * 60_000));
    assert.deepEqual(await left(), []);
    assert.notEqual((await rowOf())?.doneAt, null);
    assert.deepEqual(chat.signInAdmin.requests.at(-1), { path: `/auth/v1/admin/users/${userId}`, key: "Bearer sb_secret_test" });
  });

  it("deletes nothing when it could not delete the sign-in", TEST, async () => {
    await fill();
    delete process.env.SUPABASE_SECRET_KEY;
    const { status, body } = await ask("DELETE", "/account");
    assert.deepEqual([status, body.code], [503, "unavailable"]);
    assert.equal((await left()).length, 9);
    assert.equal(await rowOf(), null);
  });

  it("saves nothing that was on its way", TEST, async () => {
    const { orm } = chat.db;
    const [askedId, replyId] = [randomUUID(), randomUUID()];
    await orm.public.ChatMessage.create({ id: askedId, userId, role: "user", text: "I have diabetes" });
    await orm.public.ChatMessage.create({ id: replyId, userId, role: "assistant", status: "finished", text: "Noted" });
    const { memoryAccess } = await memory.prepareReplyContext(userId, { replyId });
    const { MemoryStore } = await import("../memory/memory.store.ts");
    const store = app.get(MemoryStore, { strict: false });
    const getExchange = store.getExchange.bind(store);
    let looks = 0;
    // The job looks once more whether the messages are there, and after that it saves.
    store.getExchange = async (...args) => {
      const exchange = await getExchange(...args);
      if (++looks === 2) await deletion.deleteData(userId);
      return exchange;
    };
    const { MemoryJobsService } = await import("../memory/memory-jobs.service.ts");
    await app.get(MemoryJobsService, { strict: false }).runExtract({ userId, replyId });
    store.getExchange = getExchange;
    assert.equal(looks, 2);
    assert.deepEqual(await left(), []);

    const late = await memoryAccess.remember({ type: "prospective", content: "Take the tablet", dueAt: "2030-01-01T10:00:00Z", repeatRule: "FREQ=DAILY" });
    assert.equal(late.saved, false);
    assert.equal((await memoryAccess.remember({ type: "procedural", content: "Be short" })).saved, false);
    assert.deepEqual(await left(), []);
    // What comes after it is new, and is kept.
    const { memoryAccess: next } = await memory.prepareReplyContext(userId);
    assert.equal((await next.remember({ type: "procedural", content: "Be short" })).saved, true);
  });
});
