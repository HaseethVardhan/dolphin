import assert from "node:assert/strict";
import { once } from "node:events";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import {
  listen,
  replyWithError,
  replyWithText,
  replyWithToolCall,
  type Respond,
  sendChunk,
  sendData,
} from "../../testing/model-server.ts";
import { runAgent, type AgentEvent, type AgentInput } from "../index.ts";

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

const FAST = { attempts: 3, retryDelayMs: 1 };
const question = [{ role: "user" as const, content: "What time is it?" }];

let replies: Respond[];
let requests: ModelRequest[];
let stopServer: () => void;
let stalledReplyClosed: Promise<unknown>;

async function collect(events: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const collected: AgentEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
}

function sentText(events: AgentEvent[]): string {
  return events.reduce((text, event) => {
    if (event.type === "rewind") return event.text;
    return event.type === "text" ? text + event.text : text;
  }, "");
}

function stepsOf(events: AgentEvent[]): AgentInput["history"] {
  return events.flatMap((event) => (event.type === "step" ? event.messages : []));
}

function replyThenStall(response: ServerResponse) {
  stalledReplyClosed = once(response, "close");
  sendChunk(response, { content: "Hello" });
}

describe("runAgent", { timeout: 10_000 }, () => {
  beforeEach(async () => {
    replies = [];
    requests = [];
    const server = await listen(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      requests.push({ path: request.url, headers: request.headers, body: JSON.parse(body) });
      const reply = replies.length > 1 ? replies.shift() : replies[0];
      assert.ok(reply);
      reply(response);
    });
    stopServer = server.stop;

    process.env.LLM_BASE_URL = `${server.url}/v2`;
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_MODEL = "test-model";
  });

  afterEach(() => {
    mock.timers.reset();
    stopServer();
  });

  it("streams text and usage from the configured model", async () => {
    replies = [replyWithText(["Namaste", ", Ashish"])];

    const events = await collect(runAgent({ history: question }));

    assert.deepEqual(events.slice(0, 2), [
      { type: "text", text: "Namaste" },
      { type: "text", text: ", Ashish" },
    ]);
    const step = events[2];
    assert.ok(step?.type === "step");
    assert.equal(step.usage.inputTokens, 7);
    assert.equal(step.usage.outputTokens, 3);
    assert.deepEqual(events.slice(3), [{ type: "finished" }]);
    assert.equal(requests[0]?.path, "/v2/chat/completions");
    assert.equal(requests[0]?.headers.authorization, "Bearer test-key");
    assert.equal(requests[0]?.body.model, "test-model");
    assert.equal(requests[0]?.body.stream_options?.include_usage, true);
  });

  it("runs getCurrentTime and gives the model its result", async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-25T10:47:31Z") });
    replies = [
      replyWithToolCall("getCurrentTime", '{"timeZone":"Asia/Kolkata"}'),
      replyWithText(["It is 4:17 PM."]),
    ];

    const events = await collect(runAgent({ history: question }));

    const output = { dateTime: "2026-12-25T16:17:31+05:30[Asia/Kolkata]", weekday: "Friday" };
    assert.deepEqual(events.filter(({ type }) => type !== "step").slice(0, 3), [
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

    await collect(runAgent({ history: [...question, ...stepsOf(events), ...question] }));
    assert.deepEqual(
      requests[2]?.body.messages.map((message) => message.role),
      ["system", "user", "assistant", "tool", "assistant", "user"],
    );
  });

  it("tells the time in India when the model names no time zone", async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-25T20:00:00Z") });
    replies = [replyWithToolCall("getCurrentTime", "{}"), replyWithText(["It is 1:30 AM."])];

    const result = (await collect(runAgent({ history: question })))[1];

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

      const events = await collect(runAgent({ history: question }));

      assert.deepEqual(
        events.map((event) => event.type),
        ["tool-call", "tool-error", "step", "text", "step", "finished"],
      );
      const toolError = events[1];
      assert.ok(toolError?.type === "tool-error");
      assert.match(toolError.message, reason);
    });
  }

  it("lets the model work until it is done, without a step or output limit", async () => {
    const steps = Array.from({ length: 50 }, () => replyWithToolCall("getCurrentTime", "{}"));
    replies = [...steps, replyWithText(["Done."])];

    const last = (await collect(runAgent({ history: question }))).at(-1);

    assert.deepEqual(last, { type: "finished" });
    assert.equal(requests.length, 51);
    assert.ok(requests.every((request) => request.body.max_tokens === undefined));
  });

  it("fails without retrying when the provider rejects the key", async () => {
    replies = [replyWithError(403, "Invalid API key")];

    assert.deepEqual(await collect(runAgent({ history: question })), [
      { type: "failed", failure: { reason: "internal", message: "Invalid API key" } },
    ]);
    assert.equal(requests.length, 1);
  });

  it("waits as long as an overloaded provider asks, then recovers", async () => {
    replies = [replyWithError(503, "Overloaded"), replyWithText(["Hello"])];

    const events = await collect(runAgent({ history: question }));

    assert.deepEqual(events[0], {
      type: "retrying",
      attempt: 2,
      delayMs: 1,
      failure: { reason: "unavailable", message: "Overloaded" },
    });
    assert.deepEqual(
      events.slice(1).map((event) => event.type),
      ["text", "step", "finished"],
    );
  });

  for (const [status, reason] of [
    [503, "unavailable"],
    [429, "busy"],
  ] as const) {
    it(`gives up with "${reason}" when the provider keeps answering ${status}`, async () => {
      replies = [replyWithError(status, "Not now")];

      const events = await collect(runAgent({ history: question, limits: { attempts: 3 } }));

      assert.deepEqual(
        events.map((event) => event.type),
        ["retrying", "retrying", "failed"],
      );
      assert.deepEqual(events.at(-1), { type: "failed", failure: { reason, message: "Not now" } });
      assert.equal(requests.length, 3);
    });
  }

  for (const [problem, breakOff] of [
    [
      "the provider reports an error",
      (response: ServerResponse) => {
        sendData(response, { error: { message: "Overloaded", code: 503 } });
        response.end();
      },
    ],
    ["the connection is lost", (response: ServerResponse) => setTimeout(() => response.destroy(), 20)],
    ["the answer ends without a reason", (response: ServerResponse) => response.end()],
    ["the model falls silent", () => {}],
  ] as const) {
    it(`goes on from the text it has when ${problem} partway through`, async () => {
      replies = [
        (response) => {
          sendChunk(response, { content: "Rivers begin in small str" });
          breakOff(response);
        },
        replyWithText(["\n", "streams", " and grow."]),
      ];

      const events = await collect(
        runAgent({ history: question, limits: { ...FAST, modelSilenceMs: 200 } }),
      );

      assert.equal(sentText(events), "Rivers begin in small streams and grow.");
      assert.deepEqual(stepsOf(events), [
        {
          role: "assistant",
          content: [{ type: "text", text: "Rivers begin in small streams and grow." }],
        },
      ]);
      assert.deepEqual(events.at(-1), { type: "finished" });
      assert.deepEqual(
        requests[1]?.body.messages.map(({ role }) => role),
        ["system", "user", "assistant", "user"],
      );
      assert.equal(requests[1]?.body.messages[2]?.content, "Rivers begin in small ");
    });
  }

  it("keeps finished tool steps when a later step fails", async () => {
    replies = [
      replyWithToolCall("getCurrentTime", "{}"),
      replyWithError(503, "Overloaded"),
      replyWithText(["Done."]),
    ];

    const events = await collect(runAgent({ history: question }));

    assert.equal(events.filter(({ type }) => type === "tool-call").length, 1);
    assert.deepEqual(events.at(-1), { type: "finished" });
  });

  it("goes on from earlier progress without repeating it", async () => {
    replies = [replyWithToolCall("getCurrentTime", "{}")];
    const controller = new AbortController();
    const steps: AgentInput["history"] = [];
    for await (const event of runAgent({ history: question, signal: controller.signal })) {
      if (event.type !== "step") continue;
      steps.push(...event.messages);
      controller.abort();
    }
    requests = [];
    replies = [replyWithText(["PM."])];

    const events = await collect(
      runAgent({ history: question, progress: { steps, text: "It is 4:17 " } }),
    );

    assert.equal(sentText(events), "PM.");
    assert.deepEqual(stepsOf(events), [
      { role: "assistant", content: [{ type: "text", text: "It is 4:17 PM." }] },
    ]);
    assert.deepEqual(
      requests[0]?.body.messages.map(({ role }) => role),
      ["system", "user", "assistant", "tool", "assistant", "user"],
    );
  });

  it("goes on by itself when the provider cuts a long answer short", async () => {
    replies = [replyWithText(["One, two,"], "length"), replyWithText(["two, three."])];

    const events = await collect(runAgent({ history: question }));

    assert.equal(sentText(events), "One, two, three.");
    assert.deepEqual(events.at(-1), { type: "finished" });
  });

  it("asks again when the model answers with nothing, then says so", async () => {
    replies = [replyWithText(["  \n"])];

    const events = await collect(runAgent({ history: question, limits: FAST }));

    assert.equal(sentText(events), "");
    const last = events.at(-1);
    assert.ok(last?.type === "failed");
    assert.equal(last.failure.reason, "empty");
    assert.equal(requests.length, FAST.attempts);
  });

  it("does not ask again when the provider blocks the answer", async () => {
    replies = [replyWithText(["I"], "content_filter")];

    const last = (await collect(runAgent({ history: question }))).at(-1);

    assert.ok(last?.type === "failed");
    assert.equal(last.failure.reason, "refused");
    assert.equal(requests.length, 1);
  });

  it("names the missing setting without calling the provider", async () => {
    process.env.LLM_API_KEY = "";

    const [event, ...rest] = await collect(runAgent({ history: question }));

    assert.ok(event?.type === "failed");
    assert.equal(event.failure.reason, "internal");
    assert.match(event.failure.message, /LLM_API_KEY/);
    assert.deepEqual(rest, []);
    assert.equal(requests.length, 0);
  });

  it("stops waiting to try again when the caller cancels", async () => {
    replies = [
      (response) => {
        response.writeHead(503, { "retry-after": "30" });
        response.end();
      },
    ];
    const controller = new AbortController();
    const types: string[] = [];

    for await (const event of runAgent({ history: question, signal: controller.signal })) {
      types.push(event.type);
      setTimeout(() => controller.abort(), 10);
    }

    assert.deepEqual(types, ["retrying", "cancelled"]);
  });

  it("stops the provider request when the caller cancels", async () => {
    replies = [replyThenStall];
    const controller = new AbortController();
    const events: AgentEvent[] = [];

    for await (const event of runAgent({ history: question, signal: controller.signal })) {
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

    for await (const event of runAgent({ history: question, signal: controller.signal })) {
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

    for await (const event of runAgent({ history: question })) {
      assert.equal(event.type, "text");
      break;
    }

    await stalledReplyClosed;
  });
});
