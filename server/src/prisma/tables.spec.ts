import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestDatabase } from "../testing/database.ts";
import { lookAtTables } from "./tables.ts";

describe("lookAtTables", () => {
  let database: Awaited<ReturnType<typeof startTestDatabase>>;
  let db: (typeof import("./db.ts"))["db"];
  let pool: NonNullable<(typeof import("./db.ts"))["pool"]>;

  before(async () => {
    database = await startTestDatabase();
    const opened = await import("./db.ts");
    assert.ok(opened.pool);
    ({ db } = opened);
    pool = opened.pool;
  });
  after(async () => {
    await db?.close();
    await database?.stop();
  });

  it("is content with whoever made the tables", async () => {
    assert.deepEqual(await lookAtTables(pool), { areHidden: false, areOpen: false });
  });

  it("knows a user of Postgres who would see empty tables", async () => {
    await pool.query("create role stranger; grant usage on schema public to stranger; grant all on all tables in schema public to stranger");
    // The test database has one connection, so this holds for the next query too.
    await pool.query("set role stranger");
    try {
      assert.equal((await lookAtTables(pool)).areHidden, true);
    } finally {
      await pool.query("reset role");
    }
  });

  it("knows when Supabase shows a table to everyone", async () => {
    await pool.query("create role anon");
    assert.equal((await lookAtTables(pool)).areOpen, false);
    await pool.query("grant select on public.memories to anon");
    assert.equal((await lookAtTables(pool)).areOpen, true);
  });
});
