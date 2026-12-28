import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";

import { listen } from "../../testing/model-server.ts";
import { canDecide, howLikely, sureOf, type YesOrNo } from "./prism.ts";

interface Asked {
  model: string;
  state: string;
  questions: Record<string, { type: string; instructions: { question: string; about: unknown }; criteria: { true: string; false: string } }>;
}

const about = (what: unknown): YesOrNo => ({ question: "Is it?", about: what, yes: "it is", no: "it is not" });
const never = () => new AbortController().signal;

describe("Prism", () => {
  let server: Awaited<ReturnType<typeof listen>>;
  let asked: Asked[];
  let statuses: number[];
  let answers: Record<string, unknown> | null;
  before(async () => {
    server = await listen(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      assert.equal(request.url, "/v2/systemone");
      assert.equal(request.headers["api-subscription-key"], "test-key");
      asked.push(JSON.parse(body) as Asked);
      response.writeHead(statuses.shift() ?? 200, { "content-type": "application/json" });
      const all = Object.keys(asked.at(-1)!.questions).map((name, index) => [name, { type: "noul", noul: index / 10 }]);
      response.end(JSON.stringify({ answers: answers ?? Object.fromEntries(all) }));
    });
    process.env.SARVAM_API_KEY = "test-key";
    process.env.SARVAM_DECISIONS_URL = new URL(server.url).origin;
  });
  after(() => {
    server.stop();
    delete process.env.SARVAM_API_KEY;
    delete process.env.SARVAM_DECISIONS_URL;
  });
  beforeEach(() => {
    asked = [];
    statuses = [];
    answers = null;
  });

  it("asks everything at once, each about its own thing, and gives the answers in order", async () => {
    const all = await howLikely(Array.from({ length: 11 }, (_, index) => about({ mail: index })), never());
    assert.deepEqual(all, [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
    assert.equal(asked.length, 1);
    assert.deepEqual([asked[0]?.model, asked[0]?.state], ["sarvam-prism", ""]);
    assert.deepEqual(asked[0]?.questions.q3, {
      type: "noul",
      instructions: { question: "Is it?", about: { mail: 3 } },
      criteria: { true: "it is", false: "it is not" },
    });
    assert.deepEqual(await howLikely([], never()), []);
    assert.equal(asked.length, 1, "and nothing when there is nothing to ask");
  });

  it("sends no half of an emoji, for which all of it would be refused", async () => {
    await howLikely([about({ text: "see you 🙂".slice(0, -1) })], never());
    assert.deepEqual(asked[0]?.questions.q0?.instructions.about, { text: "see you \ufffd" });
  });

  it("tries once more when it is Prism that failed, and not when it was us", async () => {
    statuses = [503];
    assert.deepEqual(await howLikely([about(1)], never()), [0]);
    statuses = [503, 502];
    await assert.rejects(howLikely([about(1)], never()), /status 502/);
    assert.equal(asked.length, 4);
    statuses = [422];
    await assert.rejects(howLikely([about(1)], never()), /status 422/);
    assert.equal(asked.length, 5);
  });

  it("takes no answer that is not one", async () => {
    for (const wrong of [{}, { q0: { type: "noul" } }, { q0: { type: "noul", noul: 2 } }]) {
      answers = wrong;
      await assert.rejects(howLikely([about(1)], never()));
    }
  });

  it("is sure only at the ends", () => {
    assert.deepEqual([0, 0.09, 0.11, 0.5, 0.89, 0.9, 1].map(sureOf), [false, false, null, null, null, true, true]);
  });

  it("is not there without a key, or when it is turned off", () => {
    const { SARVAM_API_KEY, SARVAM_DECISIONS_URL } = process.env;
    assert.equal(canDecide(), true);
    process.env.SARVAM_DECISIONS_URL = "off";
    assert.equal(canDecide(), false);
    process.env.SARVAM_DECISIONS_URL = "";
    assert.equal(canDecide(), true);
    process.env.SARVAM_DECISIONS_URL = SARVAM_DECISIONS_URL;
    delete process.env.SARVAM_API_KEY;
    assert.equal(canDecide(), false);
    process.env.SARVAM_API_KEY = SARVAM_API_KEY;
  });

  it("leaves Prism alone for a while after it got too much", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    try {
      statuses = [429];
      await assert.rejects(howLikely([about(1)], never()), /too much/);
      await assert.rejects(howLikely([about(1)], never()), /too much/);
      assert.equal(asked.length, 1);
      mock.timers.tick(5_001);
      assert.deepEqual(await howLikely([about(1)], never()), [0]);
    } finally {
      mock.timers.reset();
    }
  });
});
