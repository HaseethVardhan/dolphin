import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { type ArgumentsHost, type INestApplication, Logger } from "@nestjs/common";
import type { HttpAdapterHost } from "@nestjs/core";
import { SqlConnectionError, SqlQueryError } from "@prisma/orm-family-sql/errors";

import { describeError } from "../describe-error.ts";
import { startChatApp } from "../testing/chat-app.ts";
import { replyWithText } from "../testing/model-server.ts";
import { ErrorFilter } from "./error.filter.ts";

const SAID = "my doctor says it is serious";

describe("ErrorFilter", () => {
  let logged: string;

  before(() => {
    const note = (...parts: unknown[]) => void (logged += `${parts.join(" ")}\n`);
    Logger.overrideLogger({ log: note, warn: note, error: note });
  });
  after(() => Logger.overrideLogger(false));

  function answerTo(error: unknown) {
    logged = "";
    const answer = { status: 0, headers: {} as Record<string, unknown>, body: {} as Record<string, unknown> };
    const response = { headersSent: false, setHeader: (name: string, value: unknown) => (answer.headers[name] = value) };
    const filter = new ErrorFilter();
    const httpAdapter = {
      isHeadersSent: () => false,
      reply: (_: unknown, body: Record<string, unknown>, status: number) => Object.assign(answer, { body, status }),
    };
    Object.assign(filter, { httpAdapterHost: { httpAdapter } as unknown as HttpAdapterHost });
    const request = { method: "POST", route: { path: "/chat/messages" }, destroyed: false, complete: true };
    const http = { getRequest: () => request, getResponse: () => response };
    filter.catch(error, { switchToHttp: () => http, getArgByIndex: () => response } as unknown as ArgumentsHost);
    return answer;
  }

  const refused = (sqlState: string) =>
    new SqlQueryError(`invalid input: "${SAID}"`, { sqlState, table: "chat_messages", constraint: "a_check", detail: `Failing row contains (${SAID})` });

  it("logs a mistake of ours with an id that the user can name, and without what they wrote", () => {
    const { status, body } = answerTo(refused("23514"));
    assert.equal(status, 500);
    assert.match(String(body.id), /^[0-9a-f]{8}$/);
    assert.match(logged, new RegExp(`${body.id} POST /chat/messages: SqlQueryError 23514 chat_messages a_check`));
    assert.match(logged, /error\.filter\.spec/);
    assert.doesNotMatch(logged + JSON.stringify(body), /doctor/);
  });

  it("logs nothing of a text that could not be read", () => {
    let error: unknown;
    try {
      JSON.parse(SAID);
    } catch (cause) {
      error = cause;
    }
    assert.equal(describeError(error), "SyntaxError");
    assert.equal(answerTo(error).status, 500);
    assert.doesNotMatch(logged, /doctor/);
  });

  it("asks to try again when the database is away, also from within a transaction", () => {
    const away = new SqlConnectionError("timeout exceeded when trying to connect");
    for (const error of [away, new Error("The transaction failed", { cause: away }), refused("57014"), refused("40P01")]) {
      const { status, headers, body } = answerTo(error);
      assert.deepEqual([status, headers["Retry-After"], body.code], [503, 2, undefined]);
    }
    assert.doesNotMatch(logged, /doctor/);
  });
});

describe("errors over HTTP", { timeout: 60_000 }, () => {
  let chat: Awaited<ReturnType<typeof startChatApp>>;
  let app: INestApplication;
  let url: string;

  before(async () => {
    chat = await startChatApp((_, response) => replyWithText(["Hi."])(response));
    ({ app, url } = await chat.startServer());
  });
  after(async () => {
    await app?.close();
    await chat?.stop();
  });

  async function ask(token: string, method: string, path: string, body: object) {
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    return (await fetch(url + path, { method, headers, body: JSON.stringify(body) })).status;
  }

  it("blames nobody else for what a request has wrong in it", async () => {
    const [token, other] = await Promise.all([chat.signToken(randomUUID()), chat.signToken(randomUUID())]);
    assert.equal(await ask(token, "DELETE", "/notifications/devices", { token: "a\u0000b" }), 400);

    const message = { id: randomUUID(), replyId: randomUUID(), text: "Hi" };
    assert.equal(await ask(token, "POST", "/chat/messages", message), 200);
    assert.equal(await ask(other, "POST", "/chat/messages", { ...message, replyId: randomUUID() }), 409);
  });
});
