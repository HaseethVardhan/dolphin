import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { connect } from "node:net";
import { after, afterEach, before, describe, it } from "node:test";

import type { NestExpressApplication } from "@nestjs/platform-express";

import { startChatApp } from "../testing/chat-app.ts";
import { replyWithText } from "../testing/model-server.ts";

describe("the whole server", { timeout: 60_000 }, () => {
  let chat: Awaited<ReturnType<typeof startChatApp>>;
  let app: NestExpressApplication;
  let url: string;

  before(async () => {
    chat = await startChatApp((_, response) => replyWithText(["Hi."])(response));
    const { createApp } = await import("../create-app.ts");
    app = await createApp({ logger: false });
    await app.listen(0, "127.0.0.1");
    url = await app.getUrl();
  });
  after(async () => {
    await app?.close();
    await chat?.stop();
  });
  afterEach(() => {
    delete process.env.UNLIMITED_USER_IDS;
  });

  async function someone(userId = randomUUID()) {
    const token = await chat.signToken(userId);
    return (method: string, path: string, body?: object, headers: Record<string, string> = {}) =>
      fetch(url + path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body && { "content-type": "application/json" }), ...headers },
        ...(body && { body: JSON.stringify(body) }),
      });
  }

  /** One after the other, until it is refused. Gives how often it went well, and the refusal. */
  async function askUntilRefused(ask: () => Promise<Response>, most: number) {
    for (let times = 0; times < most; times += 1) {
      const response = await ask();
      if (response.status === 429 || response.status === 503) return { times, response };
      await response.body?.cancel();
    }
    throw new Error(`Never refused in ${most} times`);
  }

  /** What the server says to somebody who sends the first part of a request and then waits. */
  async function answerToSlow(head: string[], start: Buffer, waitsForTheEnd = false): Promise<string> {
    const socket = connect(Number(new URL(url).port), "127.0.0.1").on("error", () => {});
    socket.write([...head, "Host: dolphin", "", ""].join("\r\n"));
    socket.write(start);
    const [answer] = await once(socket, "data");
    if (waitsForTheEnd) await once(socket, "close");
    socket.destroy();
    return String(answer);
  }

  it("does not wait for the rest of what a stranger sends, and does not let them go on for good", async () => {
    const head = ["POST /chat/messages HTTP/1.1", "Content-Type: application/json", "Content-Length: 190000"];
    const began = Date.now();
    const answer = await answerToSlow(head, Buffer.alloc(100_000, " "), true);
    assert.match(answer, /^HTTP\/1\.1 401 /);
    assert.ok(Date.now() - began < 13_000);
  });

  it("tells whoever sends a large file that their sign-in has run out", async () => {
    const body = new Uint8Array(8 * 1024 * 1024);
    for (let times = 0; times < 5; times += 1) {
      const headers = { authorization: "Bearer an.old.token" };
      const { status } = await fetch(`${url}/chat/attachments/${randomUUID()}?name=a.txt`, { method: "PUT", headers, body });
      assert.equal(status, 401);
    }
  });

  it("takes no body where everyone may ask", async () => {
    const head = ["POST /reminders/due HTTP/1.1", "Content-Type: application/json", "Content-Length: 190000"];
    assert.match(await answerToSlow(head, Buffer.alloc(100_000, " ")), /^HTTP\/1\.1 413 /);
    assert.equal((await fetch(`${url}/reminders/due`, { method: "POST" })).status, 204);
  });

  it("takes the longest message that the app sends, and says why it takes no longer one", async () => {
    const ask = await someone();
    const message = { id: randomUUID(), replyId: randomUUID(), text: "ह".repeat(20_000) };
    assert.equal((await ask("POST", "/chat/messages", message)).status, 200);

    const tooLong = await ask("POST", "/chat/messages", { ...message, text: "a".repeat(210_000) }, { origin: "https://app.example" });
    assert.equal(tooLong.status, 413);
    // Without it a browser only says that the network failed.
    assert.equal(tooLong.headers.get("access-control-allow-origin"), "*");
    assert.equal(tooLong.headers.get("x-powered-by"), null);
  });

  it("lets a browser remember that it may ask", async () => {
    const response = await fetch(`${url}/chat/work`, {
      method: "OPTIONS",
      headers: { origin: "https://app.example", "access-control-request-method": "GET", "access-control-request-headers": "authorization" },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-max-age"), "7200");
  });

  it("slows down who asks too fast, and tells them how long to wait", async () => {
    const ask = await someone();
    const { times, response } = await askUntilRefused(() => ask("GET", "/notifications"), 400);
    assert.ok(times >= 120, `refused after ${times}`);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "1");
    assert.match(response.headers.get("access-control-expose-headers") ?? "", /Retry-After/);
    const body = await response.json();
    // With a code the app would take it for the end of the day.
    assert.deepEqual([body.statusCode, body.code], [429, undefined]);

    // They can still stop what goes on, and nobody else is held back.
    assert.equal((await ask("POST", "/chat/work/stop", {})).status, 200);
    assert.equal((await (await someone())("GET", "/notifications")).status, 200);
  });

  it("has room for three devices that ask as often as the app does at its worst", async () => {
    const ask = await someone();
    const { Buckets } = await import("./buckets.ts");
    const now = performance.now();
    const real = Buckets.prototype.take;
    let at = now;
    Buckets.prototype.take = function (key) {
      return real.call(this, key, at);
    };
    try {
      // Two minutes: a reply once a second, longer work every 3 s, and presence every 30 s, on each of them.
      for (let second = 0; second < 120; second += 1) {
        at = now + second * 1_000;
        for (let device = 0; device < 3; device += 1) {
          const asked = [ask("GET", `/chat/replies/${randomUUID()}`)];
          if (second % 3 === 0) asked.push(ask("GET", "/chat/work"));
          if (second % 30 === 0) asked.push(ask("POST", "/notifications/here", { id: randomUUID(), isHere: true, idleMs: 0 }));
          for (const { status } of await Promise.all(asked)) assert.notEqual(status, 429, `second ${second}`);
        }
      }
    } finally {
      Buckets.prototype.take = real;
    }
  });

  it("counts messages for themselves, and takes the same path in other letters for the same", async () => {
    const ask = await someone();
    let turn = 0;
    const send = () => ask("POST", turn++ % 2 ? "/chat/messages" : "/Chat/Messages/", {});
    const { times } = await askUntilRefused(send, 40);
    assert.ok(times >= 20 && times < 30, `refused after ${times}`);
    assert.equal((await ask("GET", "/chat/messages")).status, 200);
  });

  it("asks for a pause between files with 503, which the app that people have tries again", async () => {
    const ask = await someone();
    const { response } = await askUntilRefused(() => ask("PUT", `/chat/attachments/${randomUUID()}?name=a.txt`), 60);
    assert.equal(response.status, 503);
    assert.ok(Number(response.headers.get("retry-after")) >= 1);
  });

  it("holds nobody back whom an operator has let off", async () => {
    const userId = randomUUID();
    process.env.UNLIMITED_USER_IDS = userId;
    const ask = await someone(userId);
    for (let times = 0; times < 40; times += 1) assert.equal((await ask("POST", "/chat/messages", {})).status, 400);
  });

  it("lets a user watch ten replies at once", async () => {
    const ask = await someone();
    const { Gate } = await import("./gate.ts");
    const gate = app.get(Gate);
    const token = await chat.signToken(randomUUID());
    const open: (() => void)[] = [];
    const watch = async () => {
      const response = { setHeader() {}, once: (_: string, close: () => void) => open.push(close) };
      const request = { method: "GET", path: `/chat/replies/${randomUUID()}/events`, headers: { authorization: `Bearer ${token}` } };
      return new Promise((resolve) => void gate.handle(request as never, response as never, resolve));
    };
    for (let times = 0; times < 10; times += 1) assert.equal(await watch(), undefined);
    assert.ok(await watch());
    open[0]?.();
    assert.equal(await watch(), undefined);
    assert.equal((await ask("GET", `/chat/replies/${randomUUID()}/events`)).status, 200);
  });

  it("says that it is well, and asks the database only now and then", async () => {
    const { pool } = await import("../prisma/db.ts");
    assert.ok(pool);
    const response = await fetch(`${url}/health`);
    assert.deepEqual([response.status, await response.json()], [200, { isWell: true }]);

    const { query } = pool;
    pool.query = () => {
      throw new Error("The database was asked again");
    };
    try {
      assert.equal((await fetch(`${url}/health`)).status, 200);
      const { AppController } = await import("../app.controller.ts");
      app.get(AppController)["last"] = null;
      assert.equal((await fetch(`${url}/health`)).status, 503);
    } finally {
      pool.query = query;
    }
  });

  it("writes one line a minute with numbers and nothing else", async () => {
    const { PulseService } = await import("../pulse/pulse.service.ts");
    const pulse = app.get(PulseService);
    pulse.line();
    await fetch(`${url}/chat/work`);
    const line = pulse.line();
    assert.match(line, /^(\w+=\d+ ?)+$/);
    for (const name of ["replies", "calls", "lines", "model", "refused=1", "mistakes=0", "connections", "waiting", "memoryMb", "longestStopMs"]) {
      assert.ok(line.includes(name), `${name} in ${line}`);
    }
    assert.match(pulse.line(), /refused=0/);
  });

  it("notes once that a user has agreed", async () => {
    const ask = await someone();
    const agree = async () => (await (await ask("POST", "/auth/agree", {})).json()).agreedAt;
    const me = async () => (await ask("GET", "/auth/me")).json();
    assert.equal((await me()).agreedAt, null);
    const agreedAt = await agree();
    assert.ok(Date.parse(agreedAt) > 0);
    assert.equal(await agree(), agreedAt);
    const profile = await me();
    assert.equal(profile.agreedAt, agreedAt);
    assert.deepEqual(Object.keys(profile).sort(), ["agreedAt", "createdAt", "email", "id", "timezone", "updatedAt"]);
    // Also for who has no profile yet.
    assert.ok(Date.parse((await (await (await someone())("POST", "/auth/agree", {})).json()).agreedAt) > 0);
  });
});
