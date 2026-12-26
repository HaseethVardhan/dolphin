import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ModelMessage } from "ai";

import { type MessageRow, toHistory, toReply } from "./chat-message.ts";

const user = (text: string) => ({ role: "user", text, callSeconds: null }) as MessageRow;

describe("toReply", () => {
  it("hides pre-tool-call text while keeping tool steps and final text", () => {
    const row = {
      id: "reply-1",
      role: "assistant",
      status: "finished",
      failure: null,
      createdAt: new Date("2026-12-26T00:00:00.000Z"),
    } as MessageRow;
    const reply = toReply(row, {
      steps: [
        {
          role: "assistant",
          content: [
            { type: "text", text: "Hi Haseeth! Let me save that." },
            { type: "tool-call", toolCallId: "call-1", toolName: "remember", input: { content: "Likes cricket" } },
          ],
        },
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: "call-1",
              toolName: "remember",
              output: { type: "json", value: { ok: true } },
            },
          ],
        },
      ],
      text: "Saved your intro!",
    });

    assert.equal(reply.text, "Saved your intro!");
    assert.deepEqual(reply.steps, [
      { id: "0", tool: "remember", status: "done", subject: "Likes cricket", at: 0 },
    ]);
  });
});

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
    const reply = { role: "assistant", text: "Pune is lovely.", steps: pages, callSeconds: null } as unknown as MessageRow;

    const history = toHistory([user("I live in Pune."), reply, user("And in winter?")]);

    assert.equal(history[0]?.content, "I live in Pune.");
    assert.equal(history.at(-2)?.content, "Pune is lovely.");
    assert.equal(history.length, 1 + pages.length + 2);
  });

  it("gives a call that has no notes yet as one message, without what nobody said", () => {
    const steps: ModelMessage[] = [
      { role: "user", content: "[The call has just connected, and you say hello.]" },
      { role: "assistant", content: "Hey!" },
      { role: "user", content: "Send me a recipe." },
      { role: "assistant", content: "Done." },
    ];
    const call = { role: "user", text: "", steps, callSeconds: 39, runId: null } as unknown as MessageRow;

    const [about, question, ...others] = toHistory([call, user("What did we talk about?")]);

    assert.match(String(about?.content), /voice call of about 1 min.*\nDolphin: Hey!\nUser: Send me a recipe\.\nDolphin: Done\.\]$/);
    assert.equal(question?.content, "What did we talk about?");
    assert.equal(others.length, 0);
  });
});
