import assert from "node:assert/strict";
import { it } from "node:test";

import type { ToolResultPart } from "ai";

import { isOnlyPromised } from "./promise.ts";

const resultOf = (output: ToolResultPart["output"]) => ({
  type: "tool-result" as const,
  toolCallId: "1",
  toolName: "sendToChat",
  output,
});
const says = (text: string) => isOnlyPromised([{ role: "assistant", content: text }]);

it("knows when Dolphin says that it does something and does not", () => {
  for (const text of [
    "I am searching for the coding benchmarks right now. One moment.",
    "Got them. Sending now.",
    "Done, it is in the chat.",
    "Let me check that for you.",
    "ठीक है, अभी internships ढूँढ लेता हूँ।",
    "भेज दिया, chat में आ गया।",
    "[endCall] Bye!",
  ]) {
    assert.equal(says(text), true, text);
  }
  for (const text of ["Canberra. Everyone thinks it's Sydney.", "Ugh, that sounds rough.", "अरे वाह, बढ़िया!"]) {
    assert.equal(says(text), false, text);
  }
});

it("does not mind when it was done", () => {
  const steps = [
    { role: "assistant" as const, content: "Sending it." },
    { role: "tool" as const, content: [resultOf({ type: "json", value: { status: "It is in the chat." } })] },
    { role: "assistant" as const, content: "Done, it is in the chat." },
  ];
  assert.equal(isOnlyPromised(steps), false);
});

it("does not take a call that failed for done", () => {
  const steps = [
    { role: "tool" as const, content: [resultOf({ type: "error-text", value: "No such tool" })] },
    { role: "assistant" as const, content: "Done, I sent it to the chat." },
  ];
  assert.equal(isOnlyPromised(steps), true);
});
