import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ModelMessage } from "ai";

import { type MessageRow, toHistory } from "./chat-message.ts";

const user = (text: string) => ({ role: "user", text }) as MessageRow;

describe("toHistory", () => {
  it("keeps the chat when an earlier reply read a lot of the web", () => {
    const pages: ModelMessage[] = Array.from({ length: 8 }, (_, index) => [
      {
        role: "assistant" as const,
        content: [{ type: "tool-call" as const, toolCallId: `${index}`, toolName: "searchWeb", input: {} }],
      },
      {
        role: "tool" as const,
        content: [
          {
            type: "tool-result" as const,
            toolCallId: `${index}`,
            toolName: "searchWeb",
            output: { type: "json" as const, value: { results: "क".repeat(17_000) } },
          },
        ],
      },
    ]).flat();
    const reply = { role: "assistant", text: "Pune is lovely.", steps: pages } as unknown as MessageRow;

    const history = toHistory([user("I live in Pune."), reply, user("And in winter?")]);

    assert.equal(history[0]?.content, "I live in Pune.");
    assert.equal(history.at(-2)?.content, "Pune is lovely.");
    assert.equal(history.length, 1 + pages.length + 2);
  });
});
