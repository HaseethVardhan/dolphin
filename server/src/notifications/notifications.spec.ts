import "reflect-metadata";

import assert from "node:assert/strict";
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";
import { generateVAPIDKeys } from "web-push";

import { startChatApp } from "../testing/chat-app.ts";
import { replyWithError, replyWithText, type Respond } from "../testing/model-server.ts";
import { type Notification, shorten } from "./notification.ts";

/** What browsers use to read a message. It comes with `web-push`. */
const { decrypt } = createRequire(import.meta.url)("http_ece") as {
  decrypt: (body: Buffer, options: object) => Buffer;
};

const TEST = { timeout: 15_000 };
const REMINDER: Notification = { kind: "reminders", title: "Reminder", body: "Call mom", url: "/chat", tag: randomUUID() };

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Buffer;
}

let chat: Awaited<ReturnType<typeof startChatApp>>;
let app: INestApplication;
let url: string;
let service: import("./notification.service.ts").NotificationService;
let userId: string;
let token: string;
let reply: Respond;
let sent: Sent[];
/** What the push services say to it. */
let respond: (request: Sent) => Response;
const realFetch = globalThis.fetch;

const phone = () => ({ platform: "ios", token: `ExponentPushToken[${randomUUID()}]` }) as const;

/** A browser that can read what is sent to it. */
function browser(address = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`) {
  const key = createECDH("prime256v1");
  key.generateKeys();
  const secret = randomBytes(16);
  return {
    device: {
      platform: "web",
      token: address,
      webKeys: { p256dh: key.getPublicKey("base64url"), auth: secret.toString("base64url") },
    } as const,
    read: (body: Buffer) =>
      JSON.parse(decrypt(body, { version: "aes128gcm", privateKey: key, authSecret: secret }).toString()),
  };
}

async function ask(method: string, path = "", body?: object, as = token) {
  const response = await realFetch(`${url}/notifications${path}`, {
    method,
    headers: { authorization: `Bearer ${as}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const here = async (id: string, isHere: boolean, idleMs = 0) =>
  assert.equal((await ask("POST", "/here", { id, isHere, idleMs })).status, 200);
const add = async (device: object) => assert.equal((await ask("PUT", "/devices", device)).status, 200);
const devices = async (id = userId) =>
  (await chat.db.orm.public.PushToken.where({ userId: id }).all()).map((row) => row.token).sort();

async function tell(notification: Partial<Notification> = {}): Promise<Sent[]> {
  sent = [];
  service.tell(userId, { ...REMINDER, ...notification });
  await service.whenDone();
  return sent;
}

/** Sends a message and waits until its reply is over, and its notification sent. */
async function talk(): Promise<string> {
  sent = [];
  const replyId = randomUUID();
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  await realFetch(`${url}/chat/messages`, { method: "POST", headers, body: JSON.stringify({ id: randomUUID(), replyId, text: "Hi" }) });
  const status = async () => (await chat.db.orm.public.ChatMessage.first({ id: replyId }))?.status;
  while ((await status()) === "working") await delay(20);
  await delay(100);
  await service.whenDone();
  return replyId;
}
const toPhone = ({ body }: Sent) => JSON.parse(body.toString())[0];

describe("notifications", () => {
  before(async () => {
    chat = await startChatApp((_body, response) => reply(response));
    const keys = generateVAPIDKeys();
    process.env.WEB_PUSH_PUBLIC_KEY = keys.publicKey;
    process.env.WEB_PUSH_PRIVATE_KEY = keys.privateKey;
    ({ app, url } = await chat.startServer());
    const { NotificationService } = await import("./notification.service.ts");
    service = app.get(NotificationService, { strict: false });
    globalThis.fetch = (async (input, init) => {
      const to = String(input);
      if (new URL(to).hostname === "127.0.0.1") return realFetch(input, init);
      const request = { url: to, headers: init?.headers as Record<string, string>, body: Buffer.from(init?.body as string) };
      sent.push(request);
      return respond(request);
    }) as typeof fetch;
  });
  after(async () => {
    globalThis.fetch = realFetch;
    await app.close();
    await chat.stop();
  });
  beforeEach(async () => {
    userId = randomUUID();
    token = await chat.signToken(userId);
    await chat.db.orm.public.UserProfile.create({ id: userId });
    reply = replyWithText(["The password is dolphin123"]);
    sent = [];
    respond = ({ url: to }) =>
      to.startsWith("https://exp.host/") ? Response.json({ data: [{ status: "ok", id: randomUUID() }] }) : new Response(null, { status: 201 });
  });

  it("reaches phones and browsers, and only the browser itself can read what it gets", TEST, async () => {
    const { device, read } = browser();
    const mobile = phone();
    await add(device);
    await add(mobile);
    const requests = await tell();
    assert.equal(requests.length, 2);

    const toExpo = requests.find((one) => one.url.startsWith("https://exp.host/"));
    const { to, title, body, data, channelId, priority, interruptionLevel, tag, collapseId } = toPhone(toExpo!);
    assert.deepEqual([to, title, body, data], [mobile.token, "Reminder", "Call mom", { url: "/chat" }]);
    assert.deepEqual([channelId, priority, interruptionLevel], ["reminders", "high", "time-sensitive"]);
    assert.deepEqual([tag, collapseId], [REMINDER.tag, REMINDER.tag]);

    const toWeb = requests.find((one) => one.url === device.token)!;
    assert.deepEqual(read(toWeb.body), { title: "Reminder", body: "Call mom", url: "/chat", tag: REMINDER.tag });
    assert.equal(toWeb.body.includes("mom"), false);
    assert.equal(toWeb.headers.Urgency, "high");
    assert.match(toWeb.headers.Topic, /^[0-9a-f]{32}$/);
    assert.match(toWeb.headers.Authorization, /^vapid t=.+, k=/);
  });

  it("forgets devices that are gone, and keeps those that only could not be reached", TEST, async () => {
    const [gone, here] = [phone(), phone()];
    const [goneBrowser, deafBrowser] = [browser().device, browser().device];
    for (const device of [gone, here, goneBrowser, deafBrowser]) await add(device);
    respond = (request) => {
      if (request.url === goneBrowser.token) return new Response(null, { status: 410 });
      if (request.url === deafBrowser.token) return new Response("bad key", { status: 403 });
      const isGone = toPhone(request).to === gone.token;
      return Response.json({ data: [isGone ? { status: "error", details: { error: "DeviceNotRegistered" } } : { status: "ok", id: "1" }] });
    };
    await tell();
    assert.deepEqual(await devices(), [here.token, deafBrowser.token].sort());
  });

  it("tries again when Expo is busy", TEST, async () => {
    await add(phone());
    let tries = 0;
    respond = () => (++tries === 1 ? new Response(null, { status: 503 }) : Response.json({ data: [{ status: "ok", id: "1" }] }));
    assert.equal((await tell()).length, 2);
  });

  it("learns from the receipts that a phone is gone, not before Expo has them", TEST, async () => {
    const device = phone();
    await add(device);
    respond = ({ url: to }) =>
      Response.json(
        to.endsWith("/getReceipts")
          ? { data: { r1: { status: "error", details: { error: "DeviceNotRegistered" } } } }
          : { data: [{ status: "ok", id: "r1" }] },
      );
    await tell();
    await service.checkReceipts();
    assert.deepEqual(await devices(), [device.token]);
    await service.checkReceipts(Date.now() + 16 * 60_000);
    assert.deepEqual(await devices(), []);
  });

  it("leaves out what the user has turned off, until they turn it on again", TEST, async () => {
    await add(phone());
    assert.deepEqual((await ask("GET")).body.muted, []);
    assert.deepEqual((await ask("PATCH", "", { kind: "reminders", isOn: false })).body.muted, ["reminders"]);
    assert.equal((await tell()).length, 0);
    assert.equal((await tell({ kind: "answers" })).length, 1);
    // Off is off, however often it is said.
    await ask("PATCH", "", { kind: "reminders", isOn: false });
    assert.deepEqual((await ask("PATCH", "", { kind: "reminders", isOn: true })).body.muted, []);
    assert.equal((await tell()).length, 1);
    assert.equal((await ask("PATCH", "", { kind: "mail", isOn: false })).status, 400);
  });

  it("says only that there is something, when the user wants it so", TEST, async () => {
    await add(phone());
    assert.equal((await ask("GET")).body.hidesWords, false);
    assert.equal((await ask("PATCH", "", { hidesWords: true })).body.hidesWords, true);
    await ask("PATCH", "", { kind: "answers", isOn: false });
    await tell({ title: "Reminder", body: "Take the HIV tablet" });
    assert.match(sent.at(-1)?.body.toString() ?? "", /"title":"Reminder","body":"Open Dolphin to see it\."/);
    assert.doesNotMatch(sent.map(({ body }) => body.toString()).join(), /HIV/);
    await ask("PATCH", "", { hidesWords: false });
    await tell({ body: "Take the HIV tablet" });
    assert.match(sent.at(-1)?.body.toString() ?? "", /HIV/);
  });

  it("keeps the newest open tabs, however many say that they are there", TEST, async () => {
    const newest = randomUUID();
    for (let count = 0; count < 25; count += 1) await here(randomUUID(), true);
    await here(newest, true);
    const rows = await chat.db.orm.public.Presence.where({ userId }).all();
    assert.equal(rows.length, 20);
    assert.ok(rows.some(({ id }) => id === newest));
  });

  it("tells who has put Dolphin away that it replied, without what it said", TEST, async () => {
    await add(phone());
    await here(randomUUID(), false);
    const replyId = await talk();
    assert.equal(sent.length, 1);
    assert.equal(toPhone(sent[0]).title, "Dolphin replied");
    assert.equal(toPhone(sent[0]).tag, replyId);
    assert.equal(sent[0].body.includes("dolphin123"), false);

    reply = replyWithError(400, "no");
    await talk();
    assert.deepEqual(sent.map((one) => toPhone(one).title), ["Dolphin could not reply"]);
  });

  it("does not tell who sees it, and a device that is put away does not speak for another", TEST, async () => {
    await add(phone());
    const [laptop, mobile] = [randomUUID(), randomUUID()];
    await here(mobile, true);
    await here(laptop, false);
    service.tell(userId, { ...REMINDER, kind: "answers" });
    service.tell(userId, REMINDER);
    await delay(200);
    assert.deepEqual(sent.map((one) => toPhone(one).title), ["Reminder"], "a reminder comes all the same");
    // They touch it, so they have seen it.
    await here(mobile, true);
    await service.whenDone();
    assert.equal(sent.length, 1);
  });

  it("tells who has walked away from a screen that is still on", TEST, async () => {
    await add(phone());
    const laptop = randomUUID();
    await here(laptop, true, 60_000);
    service.tell(userId, { ...REMINDER, kind: "approvals" });
    await delay(200);
    assert.equal(sent.length, 0, "they may be reading");
    await here(laptop, false, 120_000);
    await service.whenDone();
    assert.equal(sent.length, 1);
  });

  it("keeps nothing of who was here once the account is gone", TEST, async () => {
    const { Presence, UserProfile } = chat.db.orm.public;
    await here(randomUUID(), true);
    assert.ok(await Presence.first({ userId }));
    const { MemoryService } = await import("../memory/memory.service.ts");
    await app.get(MemoryService, { strict: false }).deleteAccountData(userId);
    await here(randomUUID(), true);
    assert.equal(await Presence.first({ userId }), null);
    assert.equal(await UserProfile.first({ id: userId }), null);
  });

  it("says that longer work is done, once", TEST, async () => {
    await add(phone());
    const { JobService } = await import("../jobs/job.service.ts");
    const jobs = app.get(JobService, { strict: false });
    const id = randomUUID();
    await chat.db.orm.public.Job.create({ id, userId, replyId: randomUUID(), title: "Comparing phones", status: "ready" });
    await chat.db.orm.public.Subtask.create({ id: randomUUID(), jobId: id, kind: "answer", status: "finished", text: "Here it is", steps: [] });
    sent = [];
    await jobs.look();
    await jobs.look();
    await service.whenDone();
    assert.deepEqual(sent.map(toPhone).map(({ title, body, tag }) => [title, body, tag]), [["Your answer is ready", "Comparing phones", id]]);
  });

  it("gives a device to whoever signed in on it last, and lets nobody else remove it", TEST, async () => {
    const device = phone();
    await add(device);
    await add(device);
    assert.deepEqual(await devices(), [device.token]);

    const other = randomUUID();
    const otherToken = await chat.signToken(other);
    await ask("DELETE", "/devices", { token: device.token }, otherToken);
    assert.deepEqual(await devices(), [device.token]);
    await ask("PUT", "/devices", device, otherToken);
    assert.deepEqual([await devices(), await devices(other)], [[], [device.token]]);
    await ask("DELETE", "/devices", { token: device.token }, otherToken);
    assert.deepEqual(await devices(other), []);
  });

  it("sends a test only to the device that asks, and not many in a row", TEST, async () => {
    const [mine, other] = [phone(), phone()];
    await add(mine);
    await add(other);
    sent = [];
    assert.deepEqual(await ask("POST", "/test", { token: mine.token }), { status: 200, body: { sent: true } });
    assert.deepEqual(sent.map((one) => toPhone(one).to), [mine.token]);
    assert.equal((await ask("POST", "/test", { token: mine.token })).status, 429);
  });

  const { webKeys } = browser().device;
  for (const [what, device] of [
    ["a machine near the server", { platform: "web", token: "https://169.254.169.254/latest", webKeys }],
    ["the server itself", { platform: "web", token: "https://localhost/", webKeys }],
    ["a name that only looks right", { platform: "web", token: "https://web.push.apple.com.evil.example/x", webKeys }],
    ["another port", { platform: "web", token: "https://fcm.googleapis.com:8443/x", webKeys }],
    ["no encryption on the way", { platform: "web", token: "http://fcm.googleapis.com/x", webKeys }],
    ["no keys to encrypt with", { platform: "web", token: "https://fcm.googleapis.com/x" }],
    ["something that is no token", { platform: "ios", token: "a-token-of-something-else" }],
  ] as const) {
    it(`sends to no device with ${what}`, TEST, async () => {
      assert.equal((await ask("PUT", "/devices", device)).status, 400);
      assert.deepEqual(await devices(), []);
    });
  }

  it("accepts the push services of all browsers", TEST, async () => {
    for (const address of [
      "https://fcm.googleapis.com/wp/abc:123",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/QAbc",
      "https://wns2-by3p.notify.windows.com/w/?token=abc",
    ]) await add(browser(address).device);
    assert.equal((await devices()).length, 4);
  });

  it("shortens what is long without breaking a letter", () => {
    assert.equal(shorten("Call\n mom"), "Call mom");
    const long = shorten("👨‍👩‍👧 कि ".repeat(60));
    assert.ok(long.length <= 180 && long.endsWith("…"));
    assert.ok(/(?:👨‍👩‍👧|कि)…$/u.test(long));
  });
});
