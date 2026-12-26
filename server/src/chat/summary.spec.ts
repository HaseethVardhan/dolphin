import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type MessageRow, toHistory } from "./chat-message.ts";
import { toFold, toSummarizerInput, trimSummary } from "./summary.ts";

const row = (role: "user" | "assistant", text: string, position = 0) =>
  ({ role, text, position, steps: role === "user" ? null : [], callSeconds: null, createdAt: new Date("2026-12-25T20:00:00Z") }) as unknown as MessageRow;
/** `turns` times a question and its answer, each of about `tokens`. */
const chatOf = (turns: number, tokens: number) =>
  Array.from({ length: turns * 2 }, (_, index) => row(index % 2 ? "assistant" : "user", "word ".repeat(tokens * 0.8), index + 1));

describe("toFold", () => {
  it("takes everything but the last few messages, and lets those start with a question", () => {
    const rows = chatOf(45, 1_000);
    const old = toFold(rows);
    assert.ok(rows.length - old.length >= 4 && rows.length - old.length <= 8, String(old.length));
    assert.equal(rows[old.length]?.role, "user");
    assert.deepEqual(toFold(rows.slice(old.length)), []);
  });

  it("takes nothing when there is nothing but the last few messages", () => {
    assert.deepEqual(toFold([]), []);
    assert.deepEqual(toFold(chatOf(2, 100)), []);
  });

  it("keeps the last question and its answer, however long they are", () => {
    const rows = [...chatOf(2, 10), ...chatOf(1, 15_000)];
    assert.equal(toFold(rows).length, 4);
    assert.deepEqual(toFold(rows.slice(4)), []);
  });

  it("takes a chat that is longer than the window in several parts, and always gets on", () => {
    let rows = chatOf(200, 1_000);
    let rounds = 0;
    for (let old = toFold(rows); old.length > 0; old = toFold(rows)) {
      rows = rows.slice(old.length);
      rounds += 1;
    }
    assert.ok(rounds === 4 || rounds === 5, String(rounds));
  });

  it("takes less when it is told to", () => {
    const rows = chatOf(50, 1_000);
    assert.ok(toFold(rows, 1 / 4).length < toFold(rows).length / 3);
  });
});

describe("the summary", () => {
  it("gives the summarizer the old notes and what was said, with its day in India", () => {
    const [input] = toSummarizerInput({ text: "- Lives in Pune", upTo: 1 }, [row("user", "Trip tomorrow"), row("assistant", "")]);
    assert.match(String(input?.content), /Lives in Pune[\s\S]*26 December,? 2026\] User: Trip tomorrow[\s\S]*Dolphin: \(No answer\.\)/);
  });

  it("comes before the newest messages, also when those do not start with a question", () => {
    const history = toHistory([row("assistant", "Here is your plan."), row("user", "Thanks")], { text: "- Lives in Pune", upTo: 1 });
    assert.equal(history.length, 3);
    assert.match(String(history[0]?.content), /Lives in Pune/);
    assert.equal(history[1]?.content, "Here is your plan.");
  });

  it("is cut between lines when it is far too long", () => {
    const short = trimSummary("- a fact about the user\n".repeat(1_000));
    assert.ok(short.length <= 12_000 && short.endsWith("the user"));
  });
});
