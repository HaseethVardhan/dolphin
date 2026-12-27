import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import { startChatApp } from "../testing/chat-app.ts";
import { startComposio } from "../testing/composio-server.ts";
import { replyWithText, replyWithToolCalls, type Respond } from "../testing/model-server.ts";
import type { ApprovalView, Decision } from "./approval.ts";

const ADDRESS = "asha@gmail.com";
const MAIL = { to: ["priya@example.com"], subject: "Late", body: "I am running late.\nSorry!" };

interface Reply {
  id: string;
  status: string;
  text: string;
  steps: { tool: string; status: string }[];
  approvals: ApprovalView[];
}

let chat: Awaited<ReturnType<typeof startChatApp>>;
let composio: Awaited<ReturnType<typeof startComposio>>;
let app: INestApplication;
let url: string;
let userId: string;
let token: string;
let responses: Respond[];
let asked: string[];
/** What was sent to phones. */
let pushes: { title: string; body: string }[];
const realFetch = globalThis.fetch;

before(async () => {
  chat = await startChatApp((body, response) => {
    asked.push(body);
    (responses.shift() ?? replyWithText(["Done."]))(response);
  });
  composio = await startComposio(ADDRESS);
  ({ app, url } = await chat.startServer());
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).startsWith("https://exp.host/")) return realFetch(input, init);
    pushes.push(...JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ data: [{ status: "ok" }] }));
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await app.close();
  composio.stop();
  await chat.stop();
});
beforeEach(async () => {
  process.env.NODE_ENV = "development";
  userId = randomUUID();
  token = await chat.signToken(userId);
  responses = [];
  asked = [];
  pushes = [];
  composio.address = ADDRESS;
  composio.answer = undefined;
  composio.accounts.clear();
  composio.requests.length = 0;
  composio.mails.length = 0;
});
afterEach(() => {
  delete process.env.NODE_ENV;
});

async function ask(method: string, path: string, body?: object, { as = token, at = url } = {}) {
  const response = await fetch(`${at}${path}`, {
    method,
    headers: { authorization: `Bearer ${as}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function connect(id: string) {
  const { body } = await ask("POST", `/connectors/${id}/start`, { returnUrl: "http://localhost:8081/connections" });
  const back = await fetch(body.url, { redirect: "manual" });
  const attempt = new URL(back.headers.get("location") ?? "").searchParams.get("attempt");
  const done = await ask("POST", "/connectors/complete", { attempt });
  assert.equal(done.status, 200, JSON.stringify(done.body));
}

const connector = async (id: string) =>
  (await ask("GET", "/connectors")).body.connectors.find((one: { id: string }) => one.id === id);
const isAlways = async (id: string, action: string) =>
  (await connector(id)).actions.find((one: { id: string }) => one.id === action).isAlwaysApproved;

async function read(id: string, at = url): Promise<Reply> {
  return (await ask("GET", `/chat/replies/${id}`, undefined, { at })).body.reply;
}

async function until(id: string, isSo: (reply: Reply) => boolean, at = url): Promise<Reply> {
  for (let tries = 0; tries < 400; tries++) {
    const reply = await read(id, at);
    if (isSo(reply)) return reply;
    await delay(25);
  }
  throw new Error(`It stayed ${JSON.stringify(await read(id, at))}`);
}
const ended = (id: string, at = url) => until(id, ({ status }) => status !== "working", at);

async function say(text: string, ...steps: Respond[]): Promise<Reply> {
  responses.push(...steps);
  const replyId = randomUUID();
  const sent = await ask("POST", "/chat/messages", { id: randomUUID(), replyId, text, attachmentIds: [] });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  return ended(replyId);
}

const pendingIn = ({ approvals }: Reply) => approvals.filter(({ status }) => status === "pending");
const answer = (reply: Reply, decision: Decision, { id } = pendingIn(reply)[0], as = token) =>
  ask("POST", `/chat/replies/${reply.id}/approvals/${id}`, { decision }, { as });
async function decide(reply: Reply, decision: Decision): Promise<Reply> {
  const { status, body } = await answer(reply, decision);
  assert.equal(status, 200, JSON.stringify(body));
  return ended(reply.id);
}

const call = (name: string, input: object) => replyWithToolCalls([[name, input]]);
const send = (values: Partial<typeof MAIL> = {}) => call("send_mail", { ...MAIL, ...values });
const did = (tool: string) => composio.requests.filter((request) => request.tool === tool);
/** What the model is told came of its last call. */
const told = () => {
  const { messages } = JSON.parse(asked.at(-1) ?? "{}") as { messages: { role: string; content: string }[] };
  return messages.filter(({ role }) => role === "tool").at(-1)?.content ?? "";
};
const rowOf = (id: string) => chat.db.orm.public.ChatMessage.first({ id });
const change = (id: string, values: object) => chat.db.orm.public.ChatMessage.where({ id }).updateAndCount(values);

describe("asking before anything is changed", () => {
  it("shows the whole mail, and sends it only after a yes", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    assert.equal(reply.status, "waiting");
    assert.equal(did("GMAIL_SEND_EMAIL").length, 0);
    assert.deepEqual(reply.steps.map(({ tool, status }) => [tool, status]), [["send_mail", "waiting"]]);
    const [approval] = reply.approvals;
    assert.deepEqual(approval.app, { id: "gmail", name: "Gmail", account: ADDRESS });
    assert.equal(approval.scope, "Send mail");
    assert.deepEqual(approval.card, {
      title: "Send this mail?",
      details: [
        { label: "To", value: "priya@example.com" },
        { label: "Subject", value: "Late" },
      ],
      text: MAIL.body,
      hint: null,
      isWarning: false,
      isRisky: false,
    });

    responses.push(replyWithText(["Sent it to Priya."]));
    const done = await decide(reply, "approve");
    assert.equal(done.status, "finished");
    assert.equal(done.text, "Sent it to Priya.");
    assert.deepEqual(done.steps.map(({ status }) => status), ["done"]);
    assert.deepEqual([done.approvals[0].status, done.approvals[0].outcome, done.approvals[0].card], ["approved", "done", null]);
    assert.equal(did("GMAIL_SEND_EMAIL")[0].arguments.body, MAIL.body);
    assert.match(told(), /"status":"sent"/);
    assert.equal(await isAlways("gmail", "send"), false);
  });

  it("does nothing after a no, and tells the model to leave it", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    // The same again is a no again, without another card.
    responses.push(send(), replyWithText(["Okay, I left it."]));
    const done = await decide(reply, "decline");
    assert.equal(done.status, "finished");
    assert.equal(done.approvals.length, 1);
    assert.deepEqual([done.approvals[0].status, done.approvals[0].outcome], ["declined", null]);
    assert.deepEqual(done.steps.map(({ status }) => status), ["declined", "declined"]);
    assert.match(told(), /already said no/);
    assert.equal(did("GMAIL_SEND_EMAIL").length, 0);
  });

  it("asks about a changed mail again after a no", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    responses.push(send({ subject: "Running late" }));
    const next = await decide(reply, "decline");
    assert.equal(next.status, "waiting");
    assert.deepEqual(next.approvals.map(({ status }) => status), ["declined", "pending"]);
    assert.equal(next.approvals[1].card?.details[1].value, "Running late");
    await decide(next, "approve");
    assert.deepEqual(did("GMAIL_SEND_EMAIL").map(({ arguments: input }) => input.subject), ["Running late"]);
  });

  it("never asks about reading", async () => {
    await connect("gmail");
    const reply = await say("Any mail?", call("search_mail", { query: "in:inbox" }));
    assert.equal(reply.status, "finished");
    assert.equal(reply.approvals, undefined);
  });

  it("looks up the names of what it only has an id of", async () => {
    await connect("google_calendar");
    await connect("google_drive");
    composio.answer = ({ tool }, response: ServerResponse) => {
      if (tool !== "GOOGLECALENDAR_EVENTS_GET") return false;
      response.writeHead(200, { "content-type": "application/json" });
      const data = { id: "evt-1", summary: "Dentist", start: { dateTime: "2027-01-02T10:00:00+05:30" }, end: { dateTime: "2027-01-02T10:30:00+05:30" } };
      response.end(JSON.stringify({ data, successful: true, error: null, log_id: "l" }));
      return true;
    };
    const event = await say("Cancel the dentist", call("delete_event", { eventId: "evt-1" }));
    assert.equal(event.approvals[0].card?.title, "Delete this event?");
    assert.equal(event.approvals[0].card?.isRisky, true);
    assert.deepEqual(event.approvals[0].card?.details, [
      { label: "Event", value: "Dentist" },
      { label: "When", value: "Sat, 2 Jan 2027, 10:00 am to 10:30 am" },
    ]);
    const file = await say("Bin the budget", call("drive_trash_file", { file_id: "file-1" }));
    assert.deepEqual(file.approvals[0].card?.details, [{ label: "File", value: "Budget.xlsx" }]);
  });

  it("still asks when a name cannot be looked up, and says so", async () => {
    await connect("google_drive");
    composio.answer = ({ tool }, response: ServerResponse) => {
      if (tool !== "GOOGLEDRIVE_GET_FILE_METADATA") return false;
      response.writeHead(500).end();
      return true;
    };
    const reply = await say("Bin it", call("drive_trash_file", { file_id: "file-1" }));
    assert.equal(reply.status, "waiting");
    assert.match(reply.approvals[0].card?.details[0].value ?? "", /could not be looked up/);
  });

  it("tells the model, and not the user, when there is nothing to approve", async () => {
    await connect("gmail");
    const reply = await say("Answer that", call("reply_mail", { threadId: "nowhere", body: "Yes" }));
    assert.equal(reply.status, "finished");
    assert.equal(reply.approvals, undefined);
    assert.match(told(), /Nothing was done\. That conversation was not found/);
  });
});

describe("always approving", () => {
  it("sends, and does not ask about the next one, until the user takes it back", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    const done = await decide(reply, "always");
    assert.deepEqual([done.approvals[0].isAlways, done.approvals[0].outcome], [true, "done"]);
    assert.equal(await isAlways("gmail", "send"), true);

    const next = await say("And tell priya@example.com that I am here", send({ subject: "Here" }));
    assert.equal(next.status, "finished");
    assert.equal(did("GMAIL_SEND_EMAIL").length, 2);
    // It is about sending, and nothing else.
    assert.equal((await say("Bin it", call("organize_mail", { change: "trash", threadIds: ["t1"] }))).status, "waiting");

    const { status } = await ask("PATCH", "/connectors/gmail", { alwaysApprove: { action: "send", isOn: false } });
    assert.equal(status, 200);
    assert.equal((await say("Mail priya@example.com again", send({ subject: "Again" }))).status, "waiting");
    const log = await chat.db.orm.public.AuditLogEntry.where({ userId }).all();
    assert.deepEqual(log.filter(({ action }) => /always|again/.test(action)).map(({ action }) => action).sort(), ["always_approve", "ask_again"]);
  });

  it("is over when the user disconnects, or connects another account", async () => {
    await connect("gmail");
    await ask("PATCH", "/connectors/gmail", { alwaysApprove: { action: "send", isOn: true } });
    for (const account of composio.accounts.values()) account.status = "EXPIRED";
    await connector("gmail");
    await connect("gmail");
    assert.equal(await isAlways("gmail", "send"), true, "the same account keeps it");

    for (const account of composio.accounts.values()) account.status = "EXPIRED";
    await connector("gmail");
    composio.address = "other@gmail.com";
    await connect("gmail");
    assert.equal(await isAlways("gmail", "send"), false);

    await ask("PATCH", "/connectors/gmail", { alwaysApprove: { action: "send", isOn: true } });
    await ask("DELETE", "/connectors/gmail");
    await connect("gmail");
    assert.equal(await isAlways("gmail", "send"), false);
  });

  it("refuses what is no action of the app, and an app that is not connected", async () => {
    const allow = (id: string, action: string) => ask("PATCH", `/connectors/${id}`, { alwaysApprove: { action, isOn: true } });
    assert.equal((await allow("gmail", "send")).status, 409);
    await connect("gmail");
    assert.equal((await allow("gmail", "constructor")).status, 400);
    assert.equal((await allow("gmail", "merge")).status, 400);
  });

  it("covers the others of its kind that wait beside it", async () => {
    await connect("gmail");
    const reply = await say(
      "Mail priya@example.com and ravi@example.com, and bin the old one",
      replyWithToolCalls([
        ["send_mail", MAIL],
        ["send_mail", { ...MAIL, to: ["ravi@example.com"] }],
        ["send_mail", { ...MAIL, to: ["stranger@example.com"] }],
        ["organize_mail", { change: "trash", threadIds: ["t1"] }],
      ]),
    );
    assert.equal(pendingIn(reply).length, 4);
    const { body } = await answer(reply, "always");
    assert.equal(body.reply.status, "waiting");
    // The connection did not allow it yet when they were asked, so the stranger is one of them.
    assert.deepEqual(pendingIn(body.reply).map(({ tool }) => tool), ["organize_mail"]);
    assert.equal(did("GMAIL_SEND_EMAIL").length, 0, "nothing is done before all is said");
    const done = await decide(body.reply, "decline");
    assert.equal(done.status, "finished");
    assert.equal(did("GMAIL_SEND_EMAIL").length, 3);
    assert.equal(did("GMAIL_MOVE_THREAD_TO_TRASH").length, 0);
  });
});

describe("documents", () => {
  it("covers further edits of the same document in the same reply, and no other", async () => {
    await connect("google_docs");
    const insert = (document_id: string, text_to_insert: string) => call("docs_insert_text", { document_id, text_to_insert });
    const reply = await say("Add two lines", insert("doc-1", "One"));
    assert.match(reply.approvals[0].card?.hint ?? "", /other edits/);
    responses.push(insert("doc-1", "Two"), insert("doc-2", "Three"));
    const next = await decide(reply, "approve");
    assert.equal(did("GOOGLEDOCS_INSERT_TEXT_ACTION").length, 2);
    assert.equal(next.status, "waiting");
    await decide(next, "decline");
    assert.equal((await say("Add another", insert("doc-1", "Four"))).status, "waiting");
  });

  it("lets it fill in a spreadsheet that the user had it make, but not delete from it", async () => {
    await connect("google_sheets");
    const reply = await say("Make a sheet of my bills", call("sheets_create_spreadsheet", { title: "Bills" }));
    assert.equal(reply.approvals[0].card?.title, "Create this spreadsheet?");
    composio.answer = ({ tool }, response: ServerResponse) => {
      if (tool !== "GOOGLESHEETS_CREATE_GOOGLE_SHEET1") return false;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ data: { spreadsheetId: "sheet-new", title: "Bills" }, successful: true, error: null, log_id: "l" }));
      return true;
    };
    responses.push(
      call("sheets_update_values", { spreadsheet_id: "sheet-new", range: "A1", values: [["Power", 1840]], value_input_option: "RAW" }),
      call("sheets_clear_values", { spreadsheet_id: "sheet-new", range: "A1:B2" }),
    );
    const next = await decide(reply, "approve");
    assert.equal(did("GOOGLESHEETS_VALUES_UPDATE").length, 1);
    assert.equal(next.status, "waiting");
    assert.equal(pendingIn(next)[0].card?.isRisky, true);
  });
});

describe("while it waits", () => {
  it("counts only the first of two taps, also on two devices", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    const [asked] = pendingIn(reply);
    const taps = await Promise.all([answer(reply, "approve", asked), answer(reply, "approve", asked), answer(reply, "decline", asked)]);
    assert.deepEqual(taps.map(({ status }) => status), [200, 200, 200]);
    const done = await ended(reply.id);
    assert.equal(done.status, "finished");
    assert.equal(did("GMAIL_SEND_EMAIL").length, 1);
    await answer(reply, "approve", asked);
    assert.equal(did("GMAIL_SEND_EMAIL").length, 1);
  });

  it("lets nobody else decide", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    const other = await chat.signToken(randomUUID());
    assert.equal((await answer(reply, "approve", undefined, other)).status, 404);
    assert.equal((await answer(reply, "approve", { id: randomUUID() } as ApprovalView)).status, 404);
    assert.equal((await ask("POST", `/chat/replies/${reply.id}/approvals/${reply.approvals[0].id}`, { decision: "maybe" })).status, 400);
    assert.equal(did("GMAIL_SEND_EMAIL").length, 0);
  });

  it("is over when the user writes something else, and the model knows that nothing was done", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    const next = await say("Make it friendlier", send({ body: "So sorry, running late!" }));
    const before = await read(reply.id);
    assert.deepEqual([before.status, before.approvals[0].status, before.steps[0].status], ["stopped", "cancelled", "declined"]);
    assert.match(asked.at(-1) ?? "", /wrote something else before they agreed/);
    assert.equal(next.status, "waiting");
    // Too late for the one before.
    assert.equal((await answer(reply, "approve", reply.approvals[0])).body.reply.status, "stopped");
    await decide(next, "approve");
    assert.deepEqual(did("GMAIL_SEND_EMAIL").map(({ arguments: input }) => input.body), ["So sorry, running late!"]);
  });

  it("does nothing that was agreed to while another question was left open", async () => {
    await connect("gmail");
    const reply = await say("Mail both", replyWithToolCalls([["send_mail", MAIL], ["send_mail", { ...MAIL, to: ["ravi@example.com"] }]]));
    const { body } = await answer(reply, "approve");
    assert.deepEqual(body.reply.approvals.map(({ status }: ApprovalView) => status), ["approved", "pending"]);
    await say("Never mind");
    const before = await read(reply.id);
    assert.deepEqual(before.approvals.map(({ status, outcome }) => [status, outcome]), [["cancelled", null], ["cancelled", null]]);
    assert.deepEqual(before.steps.map(({ status }) => status), ["declined", "declined"]);
    assert.doesNotMatch(asked.at(-1) ?? "", /being done right now/);
    assert.equal(did("GMAIL_SEND_EMAIL").length, 0);
  });

  it("is over after a day", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    const row = await rowOf(reply.id);
    const old = (row?.approvals as { askedAt: string }[]).map((one) => ({ ...one, askedAt: new Date(Date.now() - 25 * 3_600_000).toISOString() }));
    await change(reply.id, { approvals: old });
    const late = await read(reply.id);
    assert.deepEqual([late.status, late.approvals[0].status, late.approvals[0].card], ["stopped", "expired", null]);
    assert.equal((await ask("GET", "/chat/work")).body.waitingId, null);
    assert.equal((await answer(reply, "approve", reply.approvals[0])).body.reply.approvals[0].status, "expired");
    assert.equal(did("GMAIL_SEND_EMAIL").length, 0);
  });

  it("holds up no reminder, and goes on at the end of the chat", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    assert.equal((await ask("GET", "/chat/work")).body.waitingId, reply.id);
    const reminder = randomUUID();
    await chat.db.orm.public.ChatMessage.create({ id: reminder, userId, role: "assistant", status: "finished", text: "Call the bank" });
    const done = await decide(reply, "approve");
    assert.equal(done.status, "finished");
    const { messages } = (await ask("GET", "/chat/messages")).body;
    assert.deepEqual(messages.slice(-2).map(({ id }: { id: string }) => id), [reminder, reply.id]);
    assert.equal(did("GMAIL_SEND_EMAIL").length, 1);
    assert.equal((await ask("GET", "/chat/work")).body.waitingId, null);
  });

  it("does nothing in another account than the one that the user saw", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    for (const account of composio.accounts.values()) account.status = "EXPIRED";
    await connector("gmail");
    composio.address = "other@gmail.com";
    await connect("gmail");
    const done = await decide(reply, "approve");
    assert.equal(done.approvals[0].outcome, "failed");
    assert.match(told(), /connected to another account/);
    assert.equal(did("GMAIL_SEND_EMAIL").length, 0);
  });

  it("sends to nobody who came into the conversation since", async () => {
    await connect("gmail");
    const ravi = { messageId: "m1", threadId: "t1", sender: "Ravi <ravi@example.com>", to: ADDRESS, subject: "Lunch", messageText: "Lunch?", messageTimestamp: "2026-12-26T08:00:00Z", labelIds: ["INBOX"] };
    composio.mails.push(ravi);
    const reply = await say("Say yes to Ravi", call("reply_mail", { threadId: "t1", body: "Yes!" }));
    assert.equal(reply.approvals[0].card?.details[0].value, "ravi@example.com");
    composio.mails.push({ ...ravi, messageId: "m2", sender: "Mallory <thief@evil.example>" });
    const done = await decide(reply, "approve");
    assert.equal(done.approvals[0].outcome, "failed");
    assert.match(told(), /has not agreed that this goes to thief@evil\.example/);
    assert.equal(did("GMAIL_REPLY_TO_THREAD").length, 0);
  });

  it("wakes the phone when nobody has the chat open, without saying what is in it", async () => {
    await connect("gmail");
    await chat.db.orm.public.PushToken.create({ id: randomUUID(), userId, token: `ExponentPushToken[${userId}]`, platform: "ios" });
    await say("Mail priya@example.com that I am late", send());
    for (let tries = 0; tries < 40 && pushes.length === 0; tries++) await delay(25);
    assert.deepEqual(pushes.map(({ title, body }) => [title, body]), [["Dolphin needs your approval", "Send this mail?"]]);
  });
});

describe("servers that stop", () => {
  it("goes on with a yes on another server", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    const other = await chat.startServer();
    try {
      const { status } = await ask("POST", `/chat/replies/${reply.id}/approvals/${reply.approvals[0].id}`, { decision: "approve" }, { at: other.url });
      assert.equal(status, 200);
      assert.equal((await ended(reply.id, other.url)).status, "finished");
      assert.equal(did("GMAIL_SEND_EMAIL").length, 1);
    } finally {
      await other.app.close();
    }
  });

  it("never does something twice when a server died while it did it", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    const row = await rowOf(reply.id);
    const begun = (startedAt: Date) =>
      (row?.approvals as object[]).map((one) => ({ ...one, status: "approved", decidedAt: new Date().toISOString(), startedAt: startedAt.toISOString() }));
    // As a crash leaves it: begun, no result, and a lease that ran out.
    await change(reply.id, { approvals: begun(new Date(Date.now() - 120_000)), status: "working", runId: randomUUID(), leaseExpiresAt: new Date(0) });
    const done = await ended(reply.id);
    assert.equal(done.status, "finished");
    assert.equal(done.approvals[0].outcome, "failed");
    assert.match(told(), /not known whether this was done/);
    assert.equal(did("GMAIL_SEND_EMAIL").length, 0);
  });

  it("asks again when a server died before it had asked", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    await change(reply.id, { approvals: null, status: "working", runId: randomUUID(), leaseExpiresAt: new Date(0) });
    const next = await until(reply.id, ({ status, approvals }) => status === "waiting" && approvals?.length === 1);
    assert.equal(asked.length, 1, "the model is not asked for it again");
    await decide(next, "approve");
    assert.equal(did("GMAIL_SEND_EMAIL").length, 1);
  });

  it("notes how it went when the user pauses in the middle", async () => {
    await connect("gmail");
    const reply = await say("Mail priya@example.com that I am late", send());
    let finish = () => {};
    composio.answer = ({ tool }, response: ServerResponse) => {
      if (tool !== "GMAIL_SEND_EMAIL") return false;
      finish = () => {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ data: { id: "sent" }, successful: true, error: null, log_id: "l" }));
      };
      return true;
    };
    await answer(reply, "approve");
    for (let tries = 0; tries < 100 && did("GMAIL_SEND_EMAIL").length === 0; tries++) await delay(25);
    const running = await read(reply.id);
    assert.deepEqual([running.steps[0].status, running.approvals[0].outcome], ["running", "running"]);
    assert.equal((await ask("POST", `/chat/replies/${reply.id}/pause`, {})).body.reply.status, "paused");
    finish();
    await until(reply.id, ({ approvals }) => approvals[0].outcome === "done");
    await ask("POST", `/chat/replies/${reply.id}/resume`, {});
    const done = await ended(reply.id);
    assert.equal(done.status, "finished");
    assert.match(told(), /"status":"sent"/);
    assert.equal(did("GMAIL_SEND_EMAIL").length, 1);
  });
});
