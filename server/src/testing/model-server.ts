import { once } from "node:events";
import { createServer, type RequestListener, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type Respond = (response: ServerResponse) => void;

/** Serves on a free port of this computer. */
export async function listen(handler: RequestListener): Promise<{ url: string; stop: () => void }> {
  const server = createServer(handler).listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

// What follows answers the way an OpenAI-compatible model does.

export function sendData(response: ServerResponse, data: object) {
  if (!response.headersSent) response.writeHead(200, { "content-type": "text/event-stream" });
  response.write(`data: ${JSON.stringify(data)}\n\n`);
}

export function sendChunk(
  response: ServerResponse,
  delta: object,
  finishReason: string | null = null,
) {
  sendData(response, { id: "chat-1", choices: [{ index: 0, delta, finish_reason: finishReason }] });
}

export function replyWithText(text: string[], finishReason = "stop"): Respond {
  return (response) => {
    for (const content of text) sendChunk(response, { content });
    sendChunk(response, {}, finishReason);
    sendData(response, { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } });
    response.end("data: [DONE]\n\n");
  };
}

/** Asks for tools, but does not end the answer. */
export function sendToolCalls(response: ServerResponse, calls: [name: string, input: unknown][]) {
  const toolCalls = calls.map(([name, input], index) => ({
    index,
    id: `call-${index + 1}`,
    type: "function",
    function: { name, arguments: typeof input === "string" ? input : JSON.stringify(input) },
  }));
  sendChunk(response, { tool_calls: toolCalls });
}

export function replyWithToolCalls(
  calls: [name: string, input: unknown][],
  { words = "", finishReason = "tool_calls" } = {},
): Respond {
  return (response) => {
    if (words) sendChunk(response, { content: words });
    sendToolCalls(response, calls);
    sendChunk(response, {}, finishReason);
    response.end("data: [DONE]\n\n");
  };
}

export function replyWithToolCall(name: string, args = "{}"): Respond {
  return replyWithToolCalls([[name, args]]);
}

export function replyWithError(status: number, message: string): Respond {
  return (response) => {
    response.writeHead(status, { "content-type": "application/json", "retry-after-ms": "1" });
    response.end(JSON.stringify({ error: { message } }));
  };
}

/** A whole answer at once, as the jobs in the background ask for it. */
export function replyWithJson(response: ServerResponse, value: object) {
  const message = { role: "assistant", content: JSON.stringify(value) };
  response.setHeader("content-type", "application/json");
  response.end(
    JSON.stringify({
      id: "chat-1",
      object: "chat.completion",
      created: 0,
      model: "test-model",
      choices: [{ index: 0, message, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
  );
}
