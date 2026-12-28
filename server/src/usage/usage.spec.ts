import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";

import type { INestApplication } from "@nestjs/common";

import { startChatApp } from "../testing/chat-app.ts";
import { replyWithText } from "../testing/model-server.ts";
import { dayOf, forPeople, LimitReached, mostOf, resetsAt } from "./limits.ts";

const TEST = { timeout: 20_000 };

afterEach(() => {
  for (const name of ["FILES_PER_DAY", "FILE_MB_PER_DAY", "LONGER_WORK_PER_DAY", "STORAGE_MB_PER_USER"]) delete process.env[name];
});

describe("limits", () => {
  it("starts a new day at midnight in India", () => {
    assert.equal(dayOf(Date.parse("2026-12-27T18:29:59Z")), "2026-12-27");
    assert.equal(dayOf(Date.parse("2026-12-27T18:30:00Z")), "2026-12-28");
    assert.equal(resetsAt(Date.parse("2026-12-27T18:29:59Z")).toISOString(), "2026-12-27T18:30:00.000Z");
    assert.equal(resetsAt(Date.parse("2026-12-27T18:30:00Z")).toISOString(), "2026-12-28T18:30:00.000Z");
  });

  it("takes an empty or a broken setting for none, and 0 for 0", () => {
    const usual = mostOf("files");
    for (const value of ["", "  ", "many", "-5"]) {
      process.env.FILES_PER_DAY = value;
      assert.equal(mostOf("files"), usual, `"${value}"`);
    }
    process.env.FILES_PER_DAY = "0";
    assert.equal(mostOf("files"), 0);
    process.env.FILE_MB_PER_DAY = "2";
    assert.equal(mostOf("fileBytes"), 2 * 1024 * 1024);
    assert.equal(forPeople("fileBytes", mostOf("fileBytes")), 2);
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

  beforeEach(() => {
    userId = randomUUID();
  });

  const usedOf = async (kind: string) => (await chat.db.orm.public.Usage.first({ userId, day: dayOf(), kind }))?.used ?? 0;
  const isLimit = (kind: string) => (error: unknown) => error instanceof LimitReached && error.limit.kind === kind;

  it("never lets more through than the limit, however many ask at once", TEST, async () => {
    process.env.FILES_PER_DAY = "5";
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => usage.takeNow(userId, { files: 1 })));
    assert.equal(results.filter(({ status }) => status === "fulfilled").length, 5);
    assert.equal(await usedOf("files"), 5);
    await assert.rejects(usage.takeNow(userId, { files: 1 }), (error: LimitReached) => {
      assert.equal(error.getStatus(), 429);
      assert.deepEqual(error.limit, { kind: "files", most: 5, used: 5, resetsAt: resetsAt().toISOString() });
      return true;
    });
    // Nobody else is held back by that.
    await usage.takeNow(randomUUID(), { files: 1 });
  });

  it("takes all of it or nothing", TEST, async () => {
    process.env.FILE_MB_PER_DAY = "1";
    await assert.rejects(usage.takeNow(userId, { files: 1, fileBytes: 2_000_000 }), isLimit("fileBytes"));
    assert.equal(await usedOf("files"), 0);
    await usage.takeNow(userId, { files: 1, fileBytes: 1_000 });
    assert.deepEqual([await usedOf("files"), await usedOf("fileBytes")], [1, 1_000]);
  });

  it("counts nothing for what was not saved", TEST, async () => {
    const saving = chat.db.transaction(async (tx) => {
      await usage.take(tx, userId, { work: 1 });
      throw new Error("not saved");
    });
    await assert.rejects(saving, /not saved/);
    assert.equal(await usedOf("work"), 0);
  });

  it("gives back what did not happen, and never more than was used", TEST, async () => {
    const taken = await usage.takeNow(userId, { files: 2 });
    await usage.giveBack(taken);
    await usage.giveBack(taken);
    assert.equal(await usedOf("files"), 0);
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
    process.env.FILES_PER_DAY = "10";
    await usage.takeNow(userId, { files: 3, work: 1 });
    const headers = { Authorization: `Bearer ${await chat.signToken(userId)}` };
    const response = await fetch(`${url}/usage`, { headers });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      resetsAt: resetsAt().toISOString(),
      today: [
        { kind: "files", used: 3, most: 10 },
        { kind: "work", used: 1, most: 5 },
      ],
      storage: { usedMb: 0, mostMb: 500 },
    });
    assert.equal((await fetch(`${url}/usage`)).status, 401);
  });

  it("says when to come back", TEST, async () => {
    const view = usage.view.bind(usage);
    usage.view = () => Promise.reject(new LimitReached("files", 30, 30));
    const headers = { Authorization: `Bearer ${await chat.signToken(userId)}` };
    const response = await fetch(`${url}/usage`, { headers });
    usage.view = view;
    assert.equal(response.status, 429);
    const seconds = Number(response.headers.get("retry-after"));
    assert.ok(seconds > 0 && seconds <= 24 * 60 * 60, `${seconds}`);
    const body = await response.json();
    assert.equal(body.code, "limit_reached");
    assert.match(body.message, /^You have sent 30 files today/);
    assert.equal(body.limit.kind, "files");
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
