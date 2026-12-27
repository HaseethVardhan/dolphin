import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { AgentError } from "../runtime/failure.ts";
import { noteBusy, type Priority, takeTurn } from "./pace.ts";

/** Each test begins an hour after the one before, when nothing of that counts any more. */
let start = Date.parse("2026-12-28T06:00:00Z");
let begun: { name: string; at: number }[];
let refused: string[];
let stopped: AbortController;

/** Waits for a turn, and notes when it came. */
function ask(name: string, priority: Priority = "reply", userId = name, signal = stopped.signal): Promise<void> {
  return takeTurn({ priority, userId }, signal).then(
    () => void begun.push({ name, at: (Date.now() - start) / 1_000 }),
    (error: unknown) => void refused.push(`${name}: ${error instanceof AgentError ? error.reason : "stopped"}`),
  );
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

async function pass(seconds: number): Promise<void> {
  await settled();
  for (let step = 0; step < seconds * 10; step += 1) {
    mock.timers.tick(100);
    await settled();
  }
}

const names = () => begun.map(({ name }) => name);
const times = <T>(count: number, make: (index: number) => T) => Array.from({ length: count }, (_, index) => make(index));

describe("takeTurn", () => {
  beforeEach(() => {
    start += 60 * 60_000;
    mock.timers.enable({ apis: ["Date", "setInterval"], now: start });
    [begun, refused, stopped] = [[], [], new AbortController()];
    process.env.LLM_REQUESTS_PER_MINUTE = "60";
  });
  afterEach(async () => {
    stopped.abort();
    await pass(1);
    mock.timers.reset();
    delete process.env.LLM_REQUESTS_PER_MINUTE;
  });

  it("lets everybody through at once while there is room", async () => {
    times(20, (index) => ask(`user ${index}`));
    await pass(0);
    assert.equal(begun.length, 20);
  });

  it("lets 80 replies finish that come at once, and never asks more than the provider allows", async () => {
    times(80, (index) => ask(`user ${index}`));
    await pass(70);

    assert.deepEqual([begun.length, refused.length], [80, 0]);
    for (const { at } of begun) {
      const inThatMinute = begun.filter((other) => other.at > at - 60 && other.at <= at).length;
      assert.ok(inThatMinute <= 60, `${inThatMinute} within a minute`);
    }
  });

  it("does not let one user with a lot to do hold up another", async () => {
    // Six helpers that ask again as soon as they have an answer.
    const help = async (name: string) => {
      while (!stopped.signal.aborted) {
        await ask(name, "background", "busy");
        const until = Date.now() + 5_000;
        while (Date.now() < until && !stopped.signal.aborted) await settled();
      }
    };
    times(6, (index) => void help(`helper ${index}`));
    await pass(40);
    assert.equal(begun.length, 42);
    begun = [];

    void ask("reply", "reply", "other");
    void ask("other helper", "background", "other");
    await pass(0);
    assert.deepEqual(names(), ["reply"]);
    await pass(22);
    // The first place that comes free is for whoever has had less.
    assert.equal(names()[1], "other helper");
  });

  it("serves the user who has asked least, and then who came first", async () => {
    void ask("somebody");
    await pass(1);
    void ask("before", "reply", "greedy");
    times(52, (index) => ask(`user ${index}`));
    await pass(39);
    void ask("greedy again", "reply", "greedy");
    void ask("first");
    void ask("second");
    // One place comes free.
    await pass(21);
    assert.equal(names().at(-1), "first");
  });

  it("does not leave the user who has asked most waiting for good", async () => {
    times(54, (index) => ask(`before ${index}`, "reply", "greedy"));
    void ask("greedy again", "reply", "greedy");
    await pass(31);
    times(5, (index) => ask(`new ${index}`));
    await pass(31);
    assert.equal(names()[54], "greedy again");
  });

  it("puts a call through when replies have used up what is theirs", async () => {
    times(70, (index) => ask(`user ${index}`));
    await pass(0);
    assert.equal(begun.length, 54);
    void ask("call", "call");
    await pass(0);
    assert.equal(names().at(-1), "call");
  });

  it("gets on with what nobody looks at, although replies come without end", async () => {
    void (async () => {
      // Twice as many as there is room for.
      for (let index = 0; !stopped.signal.aborted; index += 1) {
        void ask(`user ${index}`);
        const until = Date.now() + 550;
        while (Date.now() < until && !stopped.signal.aborted) await settled();
      }
    })();
    await pass(40);
    void ask("helper", "background");
    await pass(120);
    assert.ok(names().includes("helper"), String(refused));
  });

  it("tells whoever has waited too long that the model is busy", async () => {
    times(60, (index) => ask(`call ${index}`, "call"));
    void ask("late call", "call");
    await pass(5);
    assert.deepEqual(refused, ["late call: busy"]);

    process.env.LLM_REQUESTS_PER_MINUTE = "1";
    times(4, (index) => ask(`reply ${index}`));
    await pass(125);
    assert.deepEqual(names().slice(-2), ["reply 0", "reply 1"]);
    assert.deepEqual(refused.slice(1), ["reply 2: busy", "reply 3: busy"]);
  });

  it("forgets whoever is stopped while they wait", async () => {
    times(54, (index) => ask(`user ${index}`));
    const leaving = new AbortController();
    void ask("leaving", "reply", "leaving", leaving.signal);
    void ask("staying");
    leaving.abort();
    await pass(62);
    assert.deepEqual(refused, ["leaving: stopped"]);
    assert.equal(names().at(-1), "staying");
    assert.equal(begun.length, 55);
    await ask("too late", "reply", "x", leaving.signal);
    assert.equal(refused.at(-1), "too late: stopped");
  });

  it("holds everybody back after the provider says that it is too much", async () => {
    noteBusy(3_000);
    void ask("reply");
    void ask("helper", "background");
    void ask("call", "call");
    await pass(2);
    assert.deepEqual(names(), []);
    await pass(2);
    assert.deepEqual(names(), ["call", "reply", "helper"]);
  });
});
