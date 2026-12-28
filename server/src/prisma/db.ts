import "dotenv/config";
import "temporal-polyfill/global";

import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import { Pool } from "pg";

import service from "../../service.ts";
import type { Contract } from "./contract.d.ts";
import contractJson from "./contract.json" with { type: "json" };
import { closeSilentConnections } from "./silent-connections.ts";

export const contract = contractFromJson<Contract>(contractJson);

function loadComposerDatabase() {
  try {
    return { database: service.load().database, composerError: undefined };
  } catch (error) {
    return { database: undefined, composerError: error };
  }
}

function openDatabase() {
  const { database, composerError } = loadComposerDatabase();
  if (database) {
    const { connection } = database;
    const pool = connection.kind === "pgPool" ? connection.pool : null;
    if (pool) closeSilentConnections(pool);
    return { db: database.client, pool };
  }
  const url = process.env.DATABASE_URL;
  if (!url) return { db: failOnFirstUse(composerError), pool: null };
  const pool = createPool(url);
  return { db: postgres({ contract, pg: pool }), pool };
}

/** Set up like the pool that Prisma Composer makes. */
function createPool(url: string): Pool {
  const limit = Number(new URL(url).searchParams.get("connection_limit"));
  const pool = new Pool({
    connectionString: url,
    ...(limit > 0 && { max: limit }),
    // Shorter than the app waits, so that it hears that there is too much to do, and tries again.
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 5_000,
    // We hang up after 10 seconds of silence, and Postgres would work on without us and keep its locks. The pooler of
    // Supabase leaves these out.
    statement_timeout: 9_000,
    idle_in_transaction_session_timeout: 15_000,
    allowExitOnIdle: true,
  });
  pool.on("error", (error) => console.error("An idle database connection was lost", error));
  closeSilentConnections(pool);
  return pool;
}

/** `pool` is what `db` asks through, for what the ORM has no words for. */
export const { db, pool } = openDatabase();

// A build imports this file without a database, so the error waits for the first use of `db`.
function failOnFirstUse(composerError: unknown): never {
  return new Proxy(
    {},
    {
      get(_target, property) {
        if (typeof property === "symbol" || property === "then") return undefined;
        throw new Error(
          "No database connection: DATABASE_URL is not set, and the app is not running under Prisma Composer. Set DATABASE_URL in .env, or start the app with its `dev:composer` script.",
          { cause: composerError },
        );
      },
    },
  ) as never;
}
