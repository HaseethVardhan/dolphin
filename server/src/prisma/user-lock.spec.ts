import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { PrismaService } from "../prisma.service.ts";
import { startTestDatabase } from "../testing/database.ts";
import { changeForUser } from "./user-lock.ts";

const TEST = { timeout: 10_000 };

describe("the lock of a user", { timeout: 60_000 }, () => {
  let database: Awaited<ReturnType<typeof startTestDatabase>>;
  let prisma: PrismaService;
  /** How many transactions were open, one after the other and at the same time. */
  let open: number;
  let most: number;
  let userId: string;

  before(async () => {
    database = await startTestDatabase();
    const { db } = await import("./db.ts");
    const transaction: typeof db.transaction = async (...args: Parameters<typeof db.transaction>) => {
      open += 1;
      most = Math.max(most, open);
      return db.transaction(...args).finally(() => (open -= 1));
    };
    prisma = { db: Object.create(db, { transaction: { value: transaction } }) };
  });
  after(async () => {
    const { db } = await import("./db.ts");
    await db.close();
    await database.stop();
  });
  beforeEach(() => {
    [open, most] = [0, 0];
    userId = randomUUID();
  });

  it("makes the changes of one user in their order, and never takes more than one connection for them", TEST, async () => {
    const order: number[] = [];
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        changeForUser(prisma, userId, async () => {
          await delay(20 - index);
          order.push(index);
        }),
      ),
    );
    assert.deepEqual(order, Array.from({ length: 20 }, (_, index) => index));
    assert.equal(most, 1);
  });

  it("goes on after a change that failed", TEST, async () => {
    const failed = changeForUser(prisma, userId, () => Promise.reject(new Error("no")));
    const next = changeForUser(prisma, userId, async () => "yes");
    await assert.rejects(failed, /no/);
    assert.equal(await next, "yes");
  });

  it("has whoever changes everything wait for the chat and for the memories", TEST, async () => {
    const done: string[] = [];
    const change = (name: string, parts?: ("chat" | "memory")[]) =>
      changeForUser(prisma, userId, async () => {
        await delay(20);
        done.push(name);
      }, parts);
    await Promise.all([change("chat"), change("memory", ["memory"]), change("all", ["chat", "memory"]), change("later"), change("later too", ["memory"])]);
    assert.deepEqual(new Set(done.slice(0, 2)), new Set(["chat", "memory"]));
    assert.equal(done[2], "all");
    assert.equal(done.length, 5);
  });
});
