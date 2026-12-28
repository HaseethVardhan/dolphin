import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { saveEnd } from "./run-lease.ts";

const MINUTE_MS = 60_000;

describe("the end of a run", () => {
  let tries: number;
  let given: unknown;

  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout", "Date"] });
    // Or what has imported `setTimeout` by its name goes on with the real one.
    syncBuiltinESMExports();
    [tries, given] = [0, undefined];
  });
  afterEach(() => {
    mock.timers.reset();
    syncBuiltinESMExports();
  });

  /** Lets time pass, and whatever waits for it happen. */
  async function pass(ms: number): Promise<void> {
    for (let passed = 0; passed < ms; passed += 500) {
      mock.timers.tick(500);
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  function save(until: number, error: Error, isStopping = () => false): Promise<void> {
    return saveEnd(
      async () => {
        tries += 1;
        if (Date.now() < until) throw error;
      },
      isStopping,
      (reason) => (given = reason),
    );
  }

  it("is saved once the database is back, also after minutes, and soon after that", async () => {
    const saving = save(4 * MINUTE_MS, new Error("Connection lost"));
    await pass(4 * MINUTE_MS + 5_000);
    await saving;
    assert.equal(given, undefined);
    assert.ok(tries < 60, String(tries));
  });

  it("is given up when the database stays away", async () => {
    const saving = save(Infinity, new Error("Connection lost"));
    await pass(6 * MINUTE_MS);
    await saving;
    assert.match(String(given), /Connection lost/);
  });

  it("is given up sooner when the database refuses it, because it would do so again", async () => {
    const saving = save(Infinity, Object.assign(new Error("Too long"), { sqlState: "22001" }));
    await pass(30_000);
    await saving;
    assert.match(String(given), /Too long/);
    assert.equal(tries, 5);
  });

  it("is left to the next server when this one stops", async () => {
    await save(Infinity, new Error("Connection lost"), () => true);
    assert.equal(tries, 1);
  });
});
