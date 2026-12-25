import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { runAgent, type AgentEvent } from "../index.ts";

interface ModelRequest {
  path: string | undefined;
  headers: IncomingHttpHeaders;
  body: {
    model: string;
    messages: Array<{ role: string; content: string }>;
    max_tokens?: number;
    stream_options?: { include_usage?: boolean };
  };
}

type Reply = (response: ServerResponse, request: ModelRequest) => void;

const question = [{ role: "user" as const, content: "What time is it?" }];

let replies: Reply[];
let requests: ModelRequest[];
let stopServer: () => void;
let stalledReplyClosed: Promise<unknown>;

function sendData(response: ServerResponse, data: object) {
  if (!response.headersSent) {
    response.writeHead(200, { "content-type": "text/event-stream" });
  }
  response.write(`data: ${JSON.stringify(data)}\n\n`);
}

function sendChunk(response: ServerResponse, delta: object, finishReason: string | null = null) {
  sendData(response, { id: "chat-1", choices: [{ index: 0, delta, finish_reason: finishReason }] });
}

function replyWithText(text: string[], finishReason = "stop"): Reply {
  return (response, request) => {
    for (const content of text) sendChunk(response, { content });
    sendChunk(response, {}, finishReason);
    if (request.body.stream_options?.include_usage) {
      sendData(response, { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } });
    }
    response.end("data: [DONE]\n\n");
  };
}

function replyWithToolCall(name: string, args: string): Reply {
  return (response) => {
    const call = { index: 0, id: "call-1", type: "function", function: { name, arguments: args } };
    sendChunk(response, { tool_calls: [call] });
    sendChunk(response, {}, "tool_calls");
    response.end("data: [DONE]\n\n");
  };
}

function replyWithError(status: number, message: string): Reply {
  return (response) => {
    response.writeHead(status, { "content-type": "application/json", "retry-after-ms": "1" });
    response.end(JSON.stringify({ error: { message } }));
  };
}

async function collect(events: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const collected: AgentEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
}

function replyThenStall(response: ServerResponse) {
  stalledReplyClosed = once(response, "close");
  sendChunk(response, { content: "Hello" });
}

describe("runAgent", { timeout: 10_000 }, () => {
  beforeEach(async () => {
    replies = [];
    requests = [];
    const server = createServer(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      const received = { path: request.url, headers: request.headers, body: JSON.parse(body) };
      requests.push(received);
      const reply = replies.length > 1 ? replies.shift() : replies[0];
      assert.ok(reply);
      reply(response, received);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    stopServer = () => {
      server.close();
      server.closeAllConnections();
    };

    process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v2`;
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_MODEL = "test-model";
  });

  afterEach(() => {
    mock.timers.reset();
    stopServer();
  });

  it("streams text and usage from the configured model", async () => {
    replies = [replyWithText(["Namaste", ", Ashish"])];

    const events = await collect(runAgent({ messages: question }));

    assert.deepEqual(events.slice(0, 2), [
      { type: "text", text: "Namaste" },
      { type: "text", text: ", Ashish" },
    ]);
    const last = events.at(-1);
    assert.ok(last?.type === "finished");
    assert.equal(last.finishReason, "stop");
    assert.equal(last.usage.inputTokens, 7);
    assert.equal(last.usage.outputTokens, 3);
    assert.equal(events.length, 3);
    assert.equal(requests[0]?.path, "/v2/chat/completions");
    assert.equal(requests[0]?.headers.authorization, "Bearer test-key");
    assert.equal(requests[0]?.body.model, "test-model");

  });

  it("runs getCurrentTime and gives the model its result", async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-25T10:47:31Z") });
    replies = [
      replyWithToolCall("getCurrentTime", '{"timeZone":"Asia/Kolkata"}'),
      replyWithText(["It is 4:17 PM."]),
    ];

    const events = await collect(runAgent({ messages: question }));

    const output = { dateTime: "2026-12-25T16:17:31+05:30[Asia/Kolkata]", weekday: "Friday" };
    assert.deepEqual(events.slice(0, 3), [
      {
        type: "tool-call",
        callId: "call-1",
        tool: "getCurrentTime",
        input: { timeZone: "Asia/Kolkata" },
      },
      { type: "tool-result", callId: "call-1", tool: "getCurrentTime", output },
      { type: "text", text: "It is 4:17 PM." },
    ]);
    const toolMessage = requests[1]?.body.messages.at(-1);
    assert.equal(toolMessage?.role, "tool");
    assert.deepEqual(JSON.parse(toolMessage?.content ?? ""), output);

    const last = events.at(-1);
    assert.ok(last?.type === "finished");
    await collect(runAgent({ messages: [...question, ...last.messages, ...question] }));
    assert.deepEqual(
      requests[2]?.body.messages.map((message) => message.role),
      ["system", "user", "assistant", "tool", "assistant", "user"],
    );
  });

  it("tells the time in India when the model names no time zone", async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-25T20:00:00Z") });
    replies = [replyWithToolCall("getCurrentTime", "{}"), replyWithText(["It is 1:30 AM."])];

    const result = (await collect(runAgent({ messages: question })))[1];

    assert.ok(result?.type === "tool-result");
    assert.deepEqual(result.output, {
      dateTime: "2026-12-26T01:30:00+05:30[Asia/Kolkata]",
      weekday: "Saturday",
    });
  });

  for (const [problem, name, args, reason] of [
    ["an unknown time zone", "getCurrentTime", '{"timeZone":"Mars/Base"}', /Mars\/Base/],
    ["input that breaks the schema", "getCurrentTime", '{"timeZone":5}', /timeZone/],
    ["a tool that does not exist", "launchRocket", "{}", /launchRocket/],
  ] as const) {
    it(`reports ${problem} and lets the model recover`, async () => {
      replies = [replyWithToolCall(name, args), replyWithText(["Sorry, which city?"])];

      const events = await collect(runAgent({ messages: question }));

      assert.deepEqual(
        events.map((event) => event.type),
        ["tool-call", "tool-error", "text", "finished"],
      );
      const toolError = events[1];
      assert.ok(toolError?.type === "tool-error");
      assert.match(toolError.message, reason);
    });
  }

  it("lets the model work until it is done, without a step or output limit", async () => {
    const steps = Array.from({ length: 50 }, () => replyWithToolCall("getCurrentTime", "{}"));
    replies = [...steps, replyWithText(["Done."])];

    const last = (await collect(runAgent({ messages: question }))).at(-1);

    assert.ok(last?.type === "finished");
    assert.equal(last.finishReason, "stop");
    assert.equal(requests.length, 51);
    assert.ok(requests.every((request) => request.body.max_tokens === undefined));
  });

  it("fails without retrying when the provider rejects the key", async () => {
    replies = [replyWithError(403, "Invalid API key")];

    assert.deepEqual(await collect(runAgent({ messages: question })), [
      { type: "failed", message: "Invalid API key", retryable: false },
    ]);
    assert.equal(requests.length, 1);
  });

  it("retries an overloaded provider and recovers", async () => {
    replies = [replyWithError(503, "Overloaded"), replyWithText(["Hello"])];

    const events = await collect(runAgent({ messages: question }));

    assert.deepEqual(
      events.map((event) => event.type),
      ["text", "finished"],
    );
  });

  it("reports a retryable failure when the provider stays overloaded", async () => {
    replies = [replyWithError(503, "Overloaded")];

    assert.deepEqual(await collect(runAgent({ messages: question })), [
      { type: "failed", message: "Overloaded", retryable: true },
    ]);
  });

  it("fails when the provider reports an error partway through a reply", async () => {
    replies = [
      (response) => {
        sendChunk(response, { content: "Hello" });
        sendData(response, { error: { message: "Overloaded", code: 503 } });
        response.end();
      },
    ];

    assert.deepEqual(await collect(runAgent({ messages: question })), [
      { type: "text", text: "Hello" },
      { type: "failed", message: "Overloaded", retryable: true },
    ]);
  });

  it("names the missing setting without calling the provider", async () => {
    process.env.LLM_API_KEY = "";

    const [event, ...rest] = await collect(runAgent({ messages: question }));

    assert.ok(event?.type === "failed");
    assert.match(event.message, /LLM_API_KEY/);
    assert.equal(event.retryable, false);
    assert.deepEqual(rest, []);
    assert.equal(requests.length, 0);
  });

  it("stops the provider request when the caller cancels", async () => {
    replies = [replyThenStall];
    const controller = new AbortController();
    const events: AgentEvent[] = [];

    for await (const event of runAgent({ messages: question, signal: controller.signal })) {
      events.push(event);
      controller.abort();
    }

    assert.deepEqual(events, [{ type: "text", text: "Hello" }, { type: "cancelled" }]);
    await stalledReplyClosed;
  });

  it("sends no more text once the caller cancels, even if the reply has arrived", async () => {
    replies = [replyWithText(Array.from({ length: 100 }, (_, index) => `word ${index} `))];
    const controller = new AbortController();
    const events: AgentEvent[] = [];

    for await (const event of runAgent({ messages: question, signal: controller.signal })) {
      events.push(event);
      if (events.length === 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        controller.abort();
      }
    }

    assert.deepEqual(events, [{ type: "text", text: "word 0 " }, { type: "cancelled" }]);
  });

  it("stops the provider request when the caller stops reading", async () => {
    replies = [replyThenStall];

    for await (const event of runAgent({ messages: question })) {
      assert.equal(event.type, "text");
      break;
    }

    await stalledReplyClosed;
  });
});
