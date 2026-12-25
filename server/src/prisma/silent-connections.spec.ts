import assert from "node:assert/strict";
import { once } from "node:events";
import { type AddressInfo, connect, createServer } from "node:net";
import { it } from "node:test";

import { Pool } from "pg";

import { startTestDatabase } from "../testing/database.ts";
import { closeSilentConnections } from "./silent-connections.ts";

it("replaces a connection that has gone silent", { timeout: 20_000 }, async () => {
  const database = await startTestDatabase();
  const url = new URL(process.env.DATABASE_URL ?? "");
  const { hostname, port } = url;
  let isCut = false;
  const network = createServer((client) => {
    // Only connections from before the cut are dead.
    const isAlive = isCut;
    const upstream = connect(Number(port || 5432), hostname);
    client.on("data", (data) => (!isCut || isAlive) && upstream.write(data));
    upstream.on("data", (data) => (!isCut || isAlive) && client.write(data));
    client.on("error", () => {}).on("close", () => upstream.destroy());
    upstream.on("error", () => {}).on("close", () => client.destroy());
  }).listen(0, "127.0.0.1");
  await once(network, "listening");
  url.hostname = "127.0.0.1";
  url.port = String((network.address() as AddressInfo).port);
  const pool = new Pool({ connectionString: url.href });
  pool.on("error", () => {});
  closeSilentConnections(pool, 200);

  await pool.query("select 1");
  isCut = true;
  await assert.rejects(pool.query("select 1"), /said nothing|terminated/);
  assert.equal((await pool.query("select 1 as one")).rows[0].one, 1);

  await pool.end();
  network.close();
  await database.stop();
});
