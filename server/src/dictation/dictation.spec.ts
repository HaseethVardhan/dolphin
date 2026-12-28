import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { WebSocket, WebSocketServer } from "ws";

import { startChatApp } from "../testing/chat-app.ts";

type Message = Record<string, unknown>;

async function eventually<T>(look: () => T | null | undefined | false, what: string): Promise<T> {
  for (let tries = 0; tries < 200; tries += 1) {
    const found = look();
    if (found) return found;
    await delay(20);
  }
  assert.fail(`Waited in vain for ${what}`);
}

describe("Speaking a message", { timeout: 60_000 }, () => {
  let chat: Awaited<ReturnType<typeof startChatApp>>;
  let server: Awaited<ReturnType<typeof chat.startServer>>;
  let sarvam: WebSocketServer;
  /** Every line that was opened to Sarvam, with what came on it. */
  let lines: { socket: WebSocket; address: string; key: unknown; messages: Message[] }[];
  let token: string;

  before(async () => {
    sarvam = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await once(sarvam, "listening");
    sarvam.on("connection", (socket, request) => {
      const line = { socket, address: request.url ?? "", key: request.headers["api-subscription-key"], messages: [] as Message[] };
      lines.push(line);
      socket.on("message", (data) => {
        const message = JSON.parse(String(data)) as Message;
        line.messages.push(message);
        if (message.event === "end") socket.send(JSON.stringify({ event: "session.end", usage: {} }));
      });
      socket.send(JSON.stringify({ event: "session.begin", request_id: "1" }));
    });
    process.env.SARVAM_API_KEY = "test-key";
    process.env.SARVAM_SPEECH_URL = `ws://127.0.0.1:${(sarvam.address() as AddressInfo).port}`;
    chat = await startChatApp(() => assert.fail("The model was asked"));
    server = await chat.startServer();
  });
  after(async () => {
    await server.app.close();
    await chat.stop();
    for (const socket of sarvam.clients) socket.terminate();
    sarvam.close();
  });
  beforeEach(async () => {
    lines = [];
    token = await chat.signToken(randomUUID());
  });

  async function speak({ as = token, early = [] as (Buffer | object)[] } = {}) {
    const socket = new WebSocket(`${server.url.replace("http", "ws")}/dictation`);
    const got: Message[] = [];
    let closed: { code: number; reason: string } | null = null;
    socket.on("message", (data) => got.push(JSON.parse(String(data)) as Message));
    socket.on("close", (code, reason) => (closed = { code, reason: String(reason) }));
    await new Promise((resolve, reject) => socket.once("open", resolve).once("error", reject));
    socket.send(JSON.stringify({ type: "start", token: as }));
    for (const one of early) socket.send(Buffer.isBuffer(one) ? one : JSON.stringify(one));
    return {
      socket,
      got: (type: string) => got.filter((message) => message.type === type),
      closed: () => eventually(() => closed, "the line to close"),
      isOpen: () => closed === null,
    };
  }
  const lineAt = (index: number) => eventually(() => lines[index], "a line to Sarvam");
  const soundOn = ({ messages }: { messages: Message[] }) =>
    Buffer.concat(messages.filter(({ event }) => event === "audio_input").map(({ audio }) => Buffer.from(String(audio), "base64")));
  const say = ({ socket }: { socket: WebSocket }, ...events: Message[]) => {
    for (const event of events) socket.send(JSON.stringify(event));
  };

  it("passes on what is said, and gives the words while they come and the text once it is finished", async () => {
    const app = await speak();
    const line = await lineAt(0);
    assert.match(line.address, /^\/v2\/dictate\/ws\?/);
    const settings = new URLSearchParams(line.address.split("?")[1]);
    assert.deepEqual([settings.get("mode"), settings.get("language_code"), settings.get("sample_rate")], ["codemix", "auto", "16000"]);
    assert.equal(line.key, "test-key");
    await eventually(() => app.got("ready").length === 1, "it to be ready");

    const sound = Buffer.from(Array.from({ length: 8_000 }, (_, index) => index % 251));
    app.socket.send(sound);
    await eventually(() => soundOn(line).length === sound.length, "the sound");
    assert.deepEqual(soundOn(line), sound);
    assert.ok(line.messages.every(({ audio }) => Buffer.from(String(audio), "base64").length <= 3_200), "Sarvam takes only so much at once");

    say(
      line,
      { event: "transcript.partial", utterance_idx: 0, text: "um, kal milte" },
      { event: "transcript.final", utterance_idx: 0, text: "um, कल मिलते हैं", start_s: 0.1, end_s: 1.5 },
      // The next turn can begin before this one is finished.
      { event: "transcript.partial", utterance_idx: 1, text: "bring" },
      { event: "dictation.final", utterance_idx: 0, text: "कल मिलते हैं।", degraded: null },
      { event: "transcript.partial", utterance_idx: 0, text: "too late" },
      { event: "transcript.final", utterance_idx: 1, text: "bring cake", start_s: 2, end_s: 3.25 },
      { event: "dictation.final", utterance_idx: 1, text: "Bring cake.", degraded: "llm_timeout" },
    );
    await eventually(() => app.got("text").length === 2, "both turns");
    assert.deepEqual(app.got("text"), [
      { type: "text", text: "कल मिलते हैं।", untilByte: 48_000 },
      { type: "text", text: "Bring cake.", untilByte: 104_000 },
    ]);
    assert.deepEqual(app.got("words").map(({ text }) => text), ["um, kal milte", "um, कल मिलते हैं", "um, कल मिलते हैं bring", "bring", "bring cake", ""]);

    app.socket.send(JSON.stringify({ type: "end" }));
    assert.equal((await app.closed()).code, 1000);
    assert.deepEqual(app.got("done"), [{ type: "done", why: "asked" }]);
  });

  it("keeps the order in which it was said, also when a later turn is finished first", async () => {
    const app = await speak();
    const line = await lineAt(0);
    say(
      line,
      { event: "transcript.final", utterance_idx: 0, text: "um a long one", end_s: 1 },
      { event: "transcript.final", utterance_idx: 1, text: "short", end_s: 2 },
      { event: "dictation.final", utterance_idx: 1, text: "Short." },
    );
    await eventually(() => app.got("words").at(-1)?.text === "um a long one Short.", "the words of both");
    assert.deepEqual(app.got("text"), [], "the app would forget the sound of the first one");
    say(line, { event: "dictation.final", utterance_idx: 0, text: "A long one." });
    await eventually(() => app.got("text").length === 2, "both");
    assert.deepEqual(app.got("text").map(({ text, untilByte }) => [text, untilByte]), [["A long one.", 32_000], ["Short.", 64_000]]);

    // One that is never finished holds back nothing at the end.
    say(
      line,
      { event: "transcript.partial", utterance_idx: 2, text: "lost" },
      { event: "transcript.final", utterance_idx: 3, text: "last", end_s: 4 },
      { event: "dictation.final", utterance_idx: 3, text: "Last." },
    );
    app.socket.send(JSON.stringify({ type: "end" }));
    await app.closed();
    assert.deepEqual(app.got("text").slice(2).map(({ text }) => text), ["lost", "Last."]);
  });

  it("loses nothing that is said before it knows who it is, not even the end", async () => {
    const app = await speak({ early: [Buffer.alloc(640, 1), Buffer.alloc(640, 2), { type: "end" }, Buffer.alloc(640, 3)] });
    await app.closed();
    assert.deepEqual(soundOn(lines[0]!), Buffer.concat([Buffer.alloc(640, 1), Buffer.alloc(640, 2)]));
    assert.equal(app.got("done").length, 1);
  });

  it("gives Sarvam what comes all at once no faster than it can listen, and the end after all of it", async () => {
    const app = await speak();
    const line = await lineAt(0);
    const startedAt = Date.now();
    const sound = Buffer.from(Array.from({ length: 160_000 }, (_, index) => index % 251));
    for (let at = 0; at < sound.length; at += 1_280) app.socket.send(sound.subarray(at, at + 1_280));
    app.socket.send(JSON.stringify({ type: "end" }));
    await app.closed();
    const tookMs = Date.now() - startedAt;
    assert.ok(tookMs > 900 && tookMs < 3_000, `five seconds of sound took ${tookMs} ms`);
    assert.deepEqual(soundOn(line), sound);
    assert.equal(line.messages.findIndex(({ event }) => event === "end"), line.messages.length - 1);
  });

  it("takes nobody who is not signed in", async () => {
    assert.equal((await (await speak({ as: "nonsense" })).closed()).code, 4001);
    const socket = new WebSocket(`${server.url.replace("http", "ws")}/dictation`);
    await once(socket, "open");
    socket.send(Buffer.alloc(640));
    assert.equal((await once(socket, "close"))[0], 4001);
    assert.equal(lines.length, 0, "and Sarvam hears nothing");
  });

  it("has the app come again when Sarvam hangs up, loses sound or did not understand a turn", async () => {
    const troubles: ((line: { socket: WebSocket }) => void)[] = [
      ({ socket }) => socket.close(1012),
      (line) => say(line, { event: "session.end" }),
      (line) => say(line, { event: "error", code: "audio_lost", message: "lost", is_fatal: false }),
      (line) => say(line, { event: "error", code: "overloaded", message: "too much", is_fatal: true }),
      (line) => say(line, { event: "dictation.final", utterance_idx: 0, text: "", degraded: "asr_error" }),
      ({ socket }) => socket.send("no json"),
    ];
    for (const [index, cause] of troubles.entries()) {
      const app = await speak();
      cause(await lineAt(index));
      assert.equal((await app.closed()).code, 1011, `trouble ${index}`);
      assert.deepEqual([app.got("text"), app.got("done")], [[], []]);
    }
    // One that ends nothing.
    const app = await speak();
    say(await lineAt(troubles.length), { event: "error", code: "invalid_json", message: "what?", is_fatal: false }, { event: "transcript.partial", text: "hello" });
    await eventually(() => app.got("words").length === 1, "it to go on");
    app.socket.terminate();
  });

  it("hangs up on Sarvam when the user takes it back or their network is gone", async () => {
    const app = await speak();
    const line = await lineAt(0);
    app.socket.terminate();
    await eventually(() => line.socket.readyState === WebSocket.CLOSED, "the line to Sarvam to close");
  });

  it("lets a new line take the place of one that may be dead", async () => {
    const old = await speak();
    await lineAt(0);
    const next = await speak();
    assert.deepEqual(await old.closed(), { code: 4000, reason: "elsewhere" });
    await lineAt(1);
    next.socket.send(Buffer.alloc(640));
    await eventually(() => soundOn(lines[1]!).length === 640, "the new one to be heard");
    // The end of the old one did not take the place away again.
    const last = await speak();
    assert.deepEqual(await next.closed(), { code: 4000, reason: "elsewhere" });
    last.socket.terminate();
  });

  it("does not take sound faster than anybody speaks, nor a new line again and again", async () => {
    const app = await speak();
    await lineAt(0);
    for (let sent = 0; sent < 2_600_000; sent += 32_000) app.socket.send(Buffer.alloc(32_000));
    assert.equal((await app.closed()).code, 1006);

    let refused: { code: number; reason: string } | undefined;
    for (let tries = 0; tries < 25 && !refused; tries += 1) {
      const one = await speak();
      const known = lines.length;
      await eventually(() => !one.isOpen() || lines.length > known || one.got("ready").length > 0, "an answer");
      if (!one.isOpen()) refused = await one.closed();
      else one.socket.terminate();
    }
    assert.deepEqual(refused, { code: 4000, reason: "busy" });
  });

  it("says so when there is no key", async () => {
    const { SARVAM_API_KEY } = process.env;
    delete process.env.SARVAM_API_KEY;
    try {
      assert.deepEqual(await (await speak()).closed(), { code: 4000, reason: "unavailable" });
    } finally {
      process.env.SARVAM_API_KEY = SARVAM_API_KEY;
    }
  });
});
