import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";

import type { INestApplication } from "@nestjs/common";
import { all } from "@prisma/orm-postgres/orm-client";

import { charge, priceOf, TOKENS } from "../agent-core/providers/costs.ts";
import { startChatApp } from "../testing/chat-app.ts";
import { replyWithText } from "../testing/model-server.ts";
import { dayOf, forPeople, isUnlimited, LimitReached, mostForAll, mostOf, Paused, resetsAt } from "./limits.ts";

const TEST = { timeout: 20_000 };
const SETTINGS = ["REPLIES_PER_DAY", "FILES_PER_DAY", "FILE_MB_PER_DAY", "RUPEES_PER_DAY", "RUPEES_PER_DAY_FOR_ALL", "LIMITS_MODE", "UNLIMITED_USER_IDS", "STORAGE_MB_PER_USER"];

afterEach(() => {
  for (const name of SETTINGS) delete process.env[name];
});

describe("limits", () => {
  it("starts a new day at midnight in India", () => {
    assert.equal(dayOf(Date.parse("2026-12-27T18:29:59Z")), "2026-12-27");
    assert.equal(dayOf(Date.parse("2026-12-27T18:30:00Z")), "2026-12-28");
    assert.equal(resetsAt(Date.parse("2026-12-27T18:29:59Z")).toISOString(), "2026-12-27T18:30:00.000Z");
    assert.equal(resetsAt(Date.parse("2026-12-27T18:30:00Z")).toISOString(), "2026-12-28T18:30:00.000Z");
  });

  it("takes an empty or a broken setting for none, and 0 for 0", () => {
    const usual = mostOf("replies");
    for (const value of ["", "  ", "many", "-5"]) {
      process.env.REPLIES_PER_DAY = value;
      assert.equal(mostOf("replies"), usual, `"${value}"`);
    }
    process.env.REPLIES_PER_DAY = "0";
    assert.equal(mostOf("replies"), 0);
    process.env.FILE_MB_PER_DAY = "2";
    assert.equal(mostOf("fileBytes"), 2 * 1024 * 1024);
    assert.equal(forPeople("fileBytes", mostOf("fileBytes")), 2);
  });

  it("lets an operator change what all users may cost", () => {
    process.env.RUPEES_PER_DAY_FOR_ALL = "10";
    assert.equal(mostForAll(), 10_000_000);
    assert.equal(mostForAll("50"), 50_000_000);
    assert.equal(mostForAll("a lot"), 10_000_000);
  });

  it("knows who is unlimited", () => {
    assert.equal(isUnlimited(""), false);
    process.env.UNLIMITED_USER_IDS = "a, b";
    assert.deepEqual([isUnlimited("a"), isUnlimited("b"), isUnlimited("c"), isUnlimited("")], [true, true, false, false]);
  });

  it("says no word about money", () => {
    const { limit, message } = new LimitReached("cost", mostOf("cost"), mostOf("cost"));
    assert.deepEqual([limit.most, limit.used], [null, null]);
    assert.doesNotMatch(message, /rupee|₹|cost/i);
  });

  it("works out what an answer has cost", () => {
    const usage = { inputTokens: 1_000_000, inputTokenDetails: { cacheReadTokens: 900_000 }, outputTokens: 1_000 };
    const price = priceOf(usage as never);
    assert.equal(price, 100_000 * TOKENS.chat.new + 900_000 * TOKENS.chat.cached + 1_000 * TOKENS.chat.out);
    assert.equal(priceOf({ inputTokens: undefined, outputTokens: undefined } as never), 0);
  });
});

describe("usage", () => {
  let chat: Awaited<ReturnType<typeof startChatApp>>;
  let app: INestApplication;
  let url: string;
  let usage: import("./usage.service.ts").UsageService;
  let userId: string;

  before(async () => {
    chat = await startChatApp((_, response) => replyWithText(["Hi."])(response));
    ({ app, url } = await chat.startServer());
    const { UsageService } = await import("./usage.service.ts");
    usage = app.get(UsageService);
  });

  after(async () => {
    await app?.close();
    await chat?.stop();
  });

  beforeEach(async () => {
    userId = randomUUID();
    await usage.write();
    await chat.db.orm.public.Usage.where(all()).deleteAll();
    await chat.db.orm.public.ServiceSetting.where(all()).deleteAll();
    await usage.look();
  });

  const usedOf = async (kind: string) => (await chat.db.orm.public.Usage.first({ userId, day: dayOf(), kind }))?.used ?? 0;
  const isLimit = (kind: string) => (error: unknown) => error instanceof LimitReached && error.limit.kind === kind;

  it("never lets more through than the limit, however many ask at once", TEST, async () => {
    process.env.REPLIES_PER_DAY = "5";
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => usage.takeNow(userId, { replies: 1 })));
    assert.equal(results.filter(({ status }) => status === "fulfilled").length, 5);
    assert.equal(await usedOf("replies"), 5);
    await assert.rejects(usage.takeNow(userId, { replies: 1 }), (error: LimitReached) => {
      assert.equal(error.getStatus(), 429);
      assert.deepEqual(error.limit, { kind: "replies", most: 5, used: 5, resetsAt: resetsAt().toISOString() });
      return true;
    });
    // Nobody else is held back by that.
    await usage.takeNow(randomUUID(), { replies: 1 });
  });

  it("takes all of it or nothing", TEST, async () => {
    process.env.FILES_PER_DAY = "10";
    process.env.FILE_MB_PER_DAY = "1";
    await assert.rejects(usage.takeNow(userId, { files: 1, fileBytes: 2_000_000 }), isLimit("fileBytes"));
    assert.equal(await usedOf("files"), 0);
    await usage.takeNow(userId, { files: 1, fileBytes: 1_000 });
    assert.deepEqual([await usedOf("files"), await usedOf("fileBytes")], [1, 1_000]);
  });

  it("counts nothing for what was not saved", TEST, async () => {
    const saving = chat.db.transaction(async (tx) => {
      await usage.take(tx, userId, { replies: 1 });
      throw new Error("not saved");
    });
    await assert.rejects(saving, /not saved/);
    assert.equal(await usedOf("replies"), 0);
  });

  it("gives back what did not happen, and never more than was used", TEST, async () => {
    const taken = await usage.takeNow(userId, { files: 2 });
    await usage.giveBack(taken);
    await usage.giveBack(taken);
    assert.equal(await usedOf("files"), 0);
  });

  it("stops what is new when the money of the day is gone, also before it is written down", TEST, async () => {
    process.env.RUPEES_PER_DAY = "1";
    await usage.mayBegin(userId);
    charge(userId, { cost: 600_000 });
    charge(userId, { cost: 399_999 });
    await usage.mayBegin(userId);
    charge(userId, { cost: 1 });
    await assert.rejects(usage.mayBegin(userId), isLimit("cost"));
    await usage.write();
    assert.equal(await usedOf("cost"), 1_000_000);
    await assert.rejects(usage.mayBegin(userId), isLimit("cost"));
    charge(undefined, { cost: 5 });
    charge(userId, { cost: 0 });
  });

  it("keeps what could not be written for the next time", TEST, async () => {
    const { store } = usage as unknown as { store: { addAll: (entries: unknown[]) => Promise<void> } };
    const addAll = store.addAll;
    store.addAll = () => Promise.reject(new Error("no database"));
    usage.add(userId, { web: 2 });
    await usage.write();
    store.addAll = addAll;
    usage.add(userId, { web: 1 });
    await usage.write();
    assert.equal(await usedOf("web"), 3);
  });

  it("tells a reply that goes on what is left, without asking the database again", TEST, async () => {
    process.env.RUPEES_PER_DAY = "1";
    await usage.takeNow(userId, { cost: 200_000 });
    usage.add(userId, { cost: 100_000, web: 98 });
    const budget = await usage.budgetFor(userId);
    assert.deepEqual([budget.left("cost"), budget.left("web"), budget.isSpent()], [700_000, 2, false]);
    await usage.write();
    assert.equal(budget.left("cost"), 700_000);
    usage.add(userId, { cost: 800_000, web: 1 });
    assert.deepEqual([budget.left("cost"), budget.left("web"), budget.isSpent()], [0, 1, true]);
  });

  it("only watches when it is told to", TEST, async () => {
    process.env.LIMITS_MODE = "watch";
    process.env.REPLIES_PER_DAY = "1";
    process.env.RUPEES_PER_DAY = "0";
    await usage.takeNow(userId, { replies: 3 });
    await usage.mayBegin(userId);
    assert.equal(await usedOf("replies"), 3);
    assert.equal((await usage.budgetFor(userId)).isSpent(), false);
  });

  it("never refuses those who are unlimited, and counts them", TEST, async () => {
    process.env.UNLIMITED_USER_IDS = userId;
    process.env.REPLIES_PER_DAY = "0";
    await usage.takeNow(userId, { replies: 1 });
    await usage.mayBegin(userId);
    assert.equal(await usedOf("replies"), 1);
  });

  it("rests when an operator says so, and goes on after that", TEST, async () => {
    await chat.db.orm.public.ServiceSetting.create({ id: "pause", value: "Back at 6 pm." });
    await usage.look();
    await assert.rejects(usage.mayBegin(userId), (error: Paused) => {
      assert.equal(error.getStatus(), 503);
      assert.equal(error.message, "Back at 6 pm.");
      return true;
    });
    await chat.db.orm.public.ServiceSetting.where(all()).deleteAll();
    await usage.look();
    await usage.mayBegin(userId);
  });

  it("rests for everybody when the day has cost as much as it may", TEST, async () => {
    process.env.RUPEES_PER_DAY_FOR_ALL = "2";
    charge(randomUUID(), { cost: 1_000_000 });
    charge(randomUUID(), { cost: 1_000_000 });
    await usage.write();
    await usage.look();
    await assert.rejects(usage.mayBegin(userId), Paused);
    await chat.db.orm.public.ServiceSetting.create({ id: "rupees_for_all", value: "3" });
    await usage.look();
    await usage.mayBegin(userId);
  });

  it("does not stop the service when the database does not answer", TEST, async () => {
    const { store } = usage as unknown as { store: { settings: () => Promise<Map<string, string>> } };
    const settings = store.settings;
    store.settings = () => Promise.reject(new Error("no database"));
    await usage.look();
    store.settings = settings;
    await usage.mayBegin(userId);
  });

  it("deletes counts after five weeks", TEST, async () => {
    const day = (days: number) => dayOf(Date.now() - days * 24 * 60 * 60_000);
    await chat.db.orm.public.Usage.create({ userId, day: day(40), kind: "files", used: 1 });
    await chat.db.orm.public.Usage.create({ userId, day: day(30), kind: "files", used: 1 });
    const { store } = usage as unknown as { store: { deleteOld: () => Promise<void> } };
    await store.deleteOld();
    const left = await chat.db.orm.public.Usage.where({ userId }).select("day").all();
    assert.deepEqual(left.map((row) => row.day), [day(30)]);
  });

  it("shows users what they have used, and what they keep", TEST, async () => {
    process.env.REPLIES_PER_DAY = "50";
    await usage.takeNow(userId, { replies: 3 });
    usage.add(userId, { callSeconds: 95 });
    const headers = { Authorization: `Bearer ${await chat.signToken(userId)}` };
    const response = await fetch(`${url}/usage`, { headers });
    assert.equal(response.status, 200);
    const view = await response.json();
    assert.deepEqual(view.today.slice(0, 2), [
      { kind: "replies", used: 3, most: 50 },
      { kind: "callSeconds", used: 2, most: 30 },
    ]);
    assert.deepEqual(view.storage, { usedMb: 0, mostMb: 500 });
    assert.equal(view.isPaused, false);
    assert.equal((await fetch(`${url}/usage`)).status, 401);
  });

  it("says when to come back", TEST, async () => {
    const view = usage.view.bind(usage);
    usage.view = () => Promise.reject(new LimitReached("replies", 100, 100));
    const headers = { Authorization: `Bearer ${await chat.signToken(userId)}` };
    const response = await fetch(`${url}/usage`, { headers });
    usage.view = view;
    assert.equal(response.status, 429);
    const seconds = Number(response.headers.get("retry-after"));
    assert.ok(seconds > 0 && seconds <= 24 * 60 * 60, `${seconds}`);
    const body = await response.json();
    assert.equal(body.code, "limit_reached");
    assert.match(body.message, /^You have sent 100 messages today/);
    assert.equal(body.limit.kind, "replies");
  });

  it("refuses a file that no longer fits", TEST, async () => {
    process.env.STORAGE_MB_PER_USER = "1";
    const { db } = chat;
    await db.orm.public.Attachment.create({ id: randomUUID(), userId, name: "a.txt", kind: "text", size: 900_000 });
    await usage.requireRoom(db, userId, 100_000);
    await assert.rejects(usage.requireRoom(db, userId, 200_000), (error: LimitReached) => {
      assert.deepEqual(error.limit, { kind: "storage", most: 1, used: 1, resetsAt: null });
      return true;
    });
  });
});
