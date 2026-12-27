import "reflect-metadata";

import { setTimeout as delay } from "node:timers/promises";

import { Logger } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { createApp } from "./create-app.ts";
import { describeError, placeOf } from "./describe-error.ts";
import { db, pool } from "./prisma/db.ts";
import { lookAtTables } from "./prisma/tables.ts";
import { checkSettings } from "./settings.ts";

const LONGEST_GOODBYE_MS = 10_000;
const logger = new Logger("Server");
let app: NestExpressApplication | undefined;

async function bootstrap() {
  for (const missing of checkSettings()) logger.warn(missing);
  await checkTables();
  app = await createApp();
  app.enableShutdownHooks();
  const rawPort = (process.env.PORT ?? "").trim();
  const parsedPort = rawPort.length > 0 ? Number(rawPort) : Number.NaN;
  const port =
    Number.isFinite(parsedPort) && parsedPort >= 0 && parsedPort <= 65535 ? parsedPort : 3000;
  // Phones on the same network reach it while we develop. In production only Caddy may, see `deploy/setup.sh`.
  const host = (process.env.HOST ?? "").trim();
  await (host ? app.listen(port, host) : app.listen(port));
  logger.log(`Running at http://${host || "localhost"}:${port}`);
}

/** A database that is away comes back by itself. One in which we see nothing would show everybody an empty chat. */
async function checkTables() {
  // Without an address, `db` says what to do about it.
  if (!pool) return void db.orm;
  const tables = await lookAtTables(pool).catch((error: unknown) => {
    logger.error(`Could not look at the tables, and starts all the same: ${describeError(error)}`);
    return null;
  });
  if (tables?.areHidden) {
    throw new Error("The user in DATABASE_URL does not own the tables, so every chat would look empty. Use the one that made them.");
  }
  if (tables?.areOpen) {
    logger.warn("Everyone who has the public key of the app may ask for our tables. Run deploy/close-data-api.sql.");
  }
}

// One promise that nobody waits for is no reason to end everybody's calls and replies.
process.on("unhandledRejection", (error) => {
  logger.error(`Nobody handled this: ${describeError(error)}`, placeOf(error));
});
// After this nobody knows what still works. The next server goes on with what this one hands over.
process.on("uncaughtException", (error) => {
  logger.error(`Nobody caught this, and the server ends: ${describeError(error)}`, placeOf(error));
  const goodbye = app?.close().catch(() => {});
  void Promise.race([goodbye, delay(LONGEST_GOODBYE_MS)]).finally(() => process.exit(1));
});

bootstrap().catch((error: unknown) => {
  logger.error(`Could not start. ${describeError(error)}`, placeOf(error));
  process.exit(1);
});
