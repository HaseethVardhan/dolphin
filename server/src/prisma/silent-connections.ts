import type { Pool, PoolClient } from "pg";

/** Longer than any of our queries takes. A pool must close idle connections sooner than this. */
const SILENCE_MS = 10_000;

/**
 * Closes a connection that says nothing for too long. When a network drops without a word, a query
 * on it would wait for good. A query timeout is not enough: the pool would hand out the same dead
 * connection again.
 */
export function closeSilentConnections(pool: Pool, silenceMs = SILENCE_MS): void {
  pool.on("connect", (client) => {
    const { stream } = (client as PoolClient & { connection: { stream: import("node:net").Socket } })
      .connection;
    stream.setTimeout(silenceMs, () => {
      stream.destroy(new Error(`The database said nothing for ${silenceMs} ms.`));
    });
  });
}
