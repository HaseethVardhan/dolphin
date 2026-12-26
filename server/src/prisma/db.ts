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

function createDb() {
  const { database, composerError } = loadComposerDatabase();
  if (database) {
    const { connection } = database;
    if (connection.kind === "pgPool") closeSilentConnections(connection.pool);
    return database.client;
  }
  const url = process.env.DATABASE_URL;
  if (url) return postgres({ contract, pg: createPool(url) });
  return failOnFirstUse(composerError);
}

/** Set up like the pool that Prisma Composer makes. */
function createPool(url: string): Pool {
  const limit = Number(new URL(url).searchParams.get("connection_limit"));
  const pool = new Pool({
    connectionString: url,
    ...(limit > 0 && { max: limit }),
    connectionTimeoutMillis: 20_000,
    idleTimeoutMillis: 5_000,
    allowExitOnIdle: true,
  });
  pool.on("error", (error) => console.error("An idle database connection was lost", error));
  closeSilentConnections(pool);
  return pool;
}

export const db = createDb();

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
