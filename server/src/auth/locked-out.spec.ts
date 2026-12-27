import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { startTestDatabase } from "../testing/database.ts";

describe("LockedOut", () => {
  let database: Awaited<ReturnType<typeof startTestDatabase>>;
  let db: (typeof import("../prisma/db.ts"))["db"];
  let lockedOut: import("./locked-out.ts").LockedOut;

  before(async () => {
    database = await startTestDatabase();
    ({ db } = await import("../prisma/db.ts"));
    const { LockedOut } = await import("./locked-out.ts");
    lockedOut = new LockedOut({ db });
  });

  after(async () => {
    await db?.close();
    await database?.stop();
  });

  it("knows who is blocked, until an operator takes it back", async () => {
    const id = randomUUID();
    await db.orm.public.UserProfile.create({ id, blockedAt: new Date() });
    assert.equal(lockedOut.whyOf(id), null);
    await lockedOut.look();
    assert.equal(lockedOut.whyOf(id), "blocked");
    assert.equal(lockedOut.whyOf(randomUUID()), null);
    await db.orm.public.UserProfile.where({ id }).updateAndCount({ blockedAt: null });
    await lockedOut.look();
    assert.equal(lockedOut.whyOf(id), null);
  });

  it("knows whose account is being deleted, at once and after a restart", async () => {
    const [now, before, onlyData] = [randomUUID(), randomUUID(), randomUUID()];
    lockedOut.leave(now);
    assert.equal(lockedOut.whyOf(now), "deleted");
    await db.orm.public.AccountDeletion.create({ userId: before, isAccount: true });
    await db.orm.public.AccountDeletion.create({ userId: onlyData, isAccount: false });
    await lockedOut.look();
    assert.deepEqual([now, before, onlyData].map((id) => lockedOut.whyOf(id)), ["deleted", "deleted", null]);
  });
});
