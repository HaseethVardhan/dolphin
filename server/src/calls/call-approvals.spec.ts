import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { WebSocket } from "ws";

import type { Decision } from "../approvals/approval.ts";
import type { AssistantMessage, ChatMessage } from "../chat/chat-message.ts";
import { startChatApp } from "../testing/chat-app.ts";
import { startComposio } from "../testing/composio-server.ts";
import { replyWithText, replyWithToolCalls, type Respond, sendChunk } from "../testing/model-server.ts";
import { startSpeech } from "../testing/speech-server.ts";

const ADDRESS = "asha@gmail.com";
const MAIL = { to: ["priya@example.com"], subject: "Late", body: "I am running late." };
const ON_SCREEN = /screen/;

type Request = { messages: { role: string; content: string }[]; tools?: { function: { name: string } }[] };

let chat: Awaited<ReturnType<typeof startChatApp>>;
let composio: Awaited<ReturnType<typeof startComposio>>;
let speech: Awaited<ReturnType<typeof startSpeech>>;
let server: Awaited<ReturnType<typeof chat.startServer>>;
let token: string;
let userId: string;
/** What the model was asked on the call, and in the chat. */
let onCall: Request[];
let inChat: Request[];
/** What it answers on the call, one after the other. */
let says: Respond[];
/** What it answers in the chat, when that matters. */
let typed: Respond | undefined;

async function eventually<T>(look: () => Promise<T | null | undefined | false> | T | null | undefined | false, what: string): Promise<T> {
  for (let tries = 0; tries < 200; tries += 1) {
    const found = await look();
    if (found) return found;
    await delay(40);
  }
  assert.fail(`Waited in vain for ${what}. Said: ${speech.spoken.join(" | ")}`);
}

async function ask(method: string, path: string, body?: object, at = server.url) {
  const response = await fetch(`${at}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function connect(id: string) {
  const { body } = await ask("POST", `/connectors/${id}/start`, { returnUrl: "http://localhost:8081/connections" });
  const back = await fetch(body.url, { redirect: "manual" });
  const attempt = new URL(back.headers.get("location") ?? "").searchParams.get("attempt");
  assert.equal((await ask("POST", "/connectors/complete", { attempt })).status, 200);
}

const messages = async (): Promise<ChatMessage[]> => (await ask("GET", "/chat/messages")).body.messages;
/** The replies that hold what the call asked for. */
const cards = async () => (await messages()).filter((message): message is AssistantMessage => message.role === "assistant" && message.approvals !== undefined);
const pendingIn = (replies: AssistantMessage[]) => replies.flatMap(({ id, approvals = [] }) => approvals.filter(({ status }) => status === "pending").map((one) => ({ replyId: id, ...one })));
const pending = (count = 1) =>
  eventually(async () => {
    const found = pendingIn(await cards());
    return found.length === count && found;
  }, `${count} on the screen`);
const tap = ({ replyId, id }: { replyId: string; id: string }, decision: Decision) => ask("POST", `/chat/replies/${replyId}/approvals/${id}`, { decision });
const did = (tool: string) => composio.requests.filter((request) => request.tool === tool);
const sent = () => did("GMAIL_SEND_EMAIL").length;

async function phone(callId = randomUUID(), at = server.url) {
  const socket = new WebSocket(`${at.replace("http", "ws")}/calls`);
  const heard: Record<string, unknown>[] = [];
  socket.on("message", (data, isSound) => {
    if (!isSound) heard.push(JSON.parse(String(data)));
  });
  await new Promise((resolve, reject) => socket.once("open", resolve).once("error", reject));
  socket.send(JSON.stringify({ type: "start", token, callId }));
  const state = () => heard.filter(({ type }) => type === "state").at(-1)?.state;
  const listens = () =>
    eventually(async () => {
      if (state() !== "listening") return false;
      await delay(80);
      return state() === "listening";
    }, "Dolphin to listen");
  await listens();
  return {
    callId,
    heard,
    socket,
    listens,
    /** The user says something, and Dolphin answers as the test says. */
    say: async (words: string, ...answers: Respond[]) => {
      says.push(...answers);
      const before = onCall.length;
      speech.hear(words);
      await eventually(() => onCall.length > before && says.length === 0, `an answer to "${words}"`);
      await listens();
    },
    end: async () => {
      socket.send(JSON.stringify({ type: "end" }));
      await eventually(() => heard.some(({ type }) => type === "ended"), "the end of the call");
    },
  };
}

const send = (values: Partial<typeof MAIL> = {}, words = "") => replyWithToolCalls([["send_mail", { ...MAIL, ...values }]], { words });
const lastAsked = () => onCall.at(-1) as Request;
const instructions = () => lastAsked().messages[0]?.content ?? "";
const answersHeard = () => onCall.map(({ messages }) => String(messages.at(-1)?.content)).filter((content) => content.startsWith("[They have answered"));

describe("What a voice call does in the user's apps", { timeout: 180_000 }, () => {
  before(async () => {
    speech = await startSpeech();
    chat = await startChatApp((body, response) => {
      const request = JSON.parse(body) as Request;
      const first = request.messages[0]?.content ?? "";
      if (first.includes("what was said in a voice call")) return replyWithText(["They talked."])(response);
      if (!first.includes("on the phone with a friend")) {
        inChat.push(request);
        return (typed ?? replyWithText(["Hi."]))(response);
      }
      onCall.push(request);
      return (says.shift() ?? replyWithText(["Okay."]))(response);
    });
    composio = await startComposio(ADDRESS);
    server = await chat.startServer();
  });
  after(async () => {
    await server.app.close();
    composio.stop();
    await chat.stop();
    speech.stop();
  });
  beforeEach(async () => {
    process.env.NODE_ENV = "development";
    userId = randomUUID();
    token = await chat.signToken(userId);
    onCall = [];
    inChat = [];
    says = [];
    typed = undefined;
    speech.spoken.length = 0;
    composio.answer = undefined;
    composio.accounts.clear();
    composio.requests.length = 0;
    composio.mails.length = 0;
  });

  it("asks on the screen before it sends a mail, sends it once after a tap, and says so", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Send a mail to priya@example.com that I am late", send({}, "Sure, writing it now."));
    const [card] = await pending();
    assert.equal(sent(), 0);
    assert.equal(card?.card?.title, "Send this mail?");
    assert.equal(card?.card?.text, MAIL.body);
    assert.equal(card?.scope, "Send mail");
    assert.match(speech.spoken.at(-1) ?? "", ON_SCREEN);
    assert.ok(line.heard.some(({ type }) => type === "chat"), "the app is told to look");
    // The model was not asked to say that itself.
    assert.equal(onCall.length, 1);

    says.push(replyWithText(["Done, it is with Priya."]));
    await Promise.all([tap(card!, "approve"), tap(card!, "approve")]);
    await eventually(() => speech.spoken.includes("Done, it is with Priya."), "Dolphin to say it");
    assert.equal(sent(), 1);
    assert.match(answersHeard()[0] ?? "", /"Send this mail\?" To: priya@example\.com, Subject: Late: approved and done\. The app says: \{.*"status":"sent"/);
    const [reply, ...others] = await cards();
    assert.deepEqual(others, []);
    assert.deepEqual([reply?.status, reply?.text, reply?.approvals?.[0]?.status, reply?.approvals?.[0]?.outcome], ["finished", "", "approved", "done"]);
    // Only the call goes on with it, and nobody answers in the chat as well.
    assert.equal(inChat.length, 0);
    await delay(1_500);
    assert.equal(answersHeard().length, 1);
    await line.end();
  });

  it("does not say that a mail was sent when none was", async () => {
    await connect("gmail");
    const line = await phone();
    // What happened: "sending email", and then silence.
    await line.say("Send a mail to priya@example.com that I am late", replyWithText(["Okay, sending the email now."]), send());
    await pending();
    assert.match(String(onCall[1]?.messages.at(-1)?.content), /not true yet/);
    assert.match(speech.spoken.at(-1) ?? "", ON_SCREEN);
    // And then, asked whether it was sent: "it is sent".
    await line.say("Did you send it?", replyWithText(["Yep, it's sent."]), replyWithText(["Sorry, not yet. It waits for your tap."]));
    assert.match(String(lastAsked().messages.at(-1)?.content), /waits on their screen/);
    assert.match(instructions(), /"Send this mail\?" To: priya@example\.com, Subject: Late: on their screen, waiting for a tap on Approve or Decline, NOT done/);
    assert.equal(sent(), 0);
    assert.equal(pendingIn(await cards()).length, 1);

    // Once it was, it may say so.
    const [card] = await pending();
    says.push(replyWithText(["Sent."]));
    await tap(card!, "approve");
    await eventually(() => speech.spoken.includes("Sent."), "Dolphin to say it");
    await line.listens();
    const before = onCall.length;
    await line.say("So it is sent?", replyWithText(["Yep, it's sent."]));
    assert.equal(onCall.length, before + 1);
    assert.match(instructions(), /approved and done/);
    await line.end();
  });

  it("leaves it after a no, and does not ask again by itself", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    const [card] = await pending();
    says.push(replyWithText(["Okay, left it."]));
    await tap(card!, "decline");
    await eventually(() => speech.spoken.includes("Okay, left it."), "Dolphin to say it");
    assert.match(answersHeard()[0] ?? "", /declined, NOT done/);
    // But when the user wants it after all, they are asked again.
    await line.listens();
    await line.say("Send it after all", send());
    await pending();
    assert.equal(sent(), 0);
    await line.end();
  });

  it("puts a changed one in the place of the one on the screen, and another beside it", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    await line.say("Say twenty minutes", send({ body: "I am 20 minutes late." }));
    const [changed] = await pending();
    assert.equal(changed?.card?.text, "I am 20 minutes late.");
    await line.say("And tell ravi@example.com too", send({ to: ["ravi@example.com"] }));
    // It knows that the first one is off the screen.
    assert.match(JSON.stringify(lastAsked().messages), /tookThePlaceOf.*priya@example\.com/);
    const both = await pending(2);
    assert.equal((await cards()).length, 1);
    // The same again is still the same one.
    await line.say("Send it", send({ to: ["ravi@example.com"] }));
    await pending(2);

    says.push(replyWithText(["Both are out."]));
    await tap(both[0]!, "approve");
    await tap(both[1]!, "approve");
    await eventually(() => speech.spoken.includes("Both are out."), "Dolphin to say it");
    assert.equal(sent(), 2);
    assert.equal(answersHeard().length, 1);
    assert.doesNotMatch(JSON.stringify(did("GMAIL_SEND_EMAIL")), /I am running late\..*priya/);
    await line.end();
  });

  it("takes it off the screen when the user says so", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    await pending();
    await line.say("No, forget about the mail", replyWithToolCalls([["dropCard", {}]]), replyWithText(["Okay, gone."]));
    await pending(0);
    await delay(1_000);
    assert.equal(sent(), 0);
    // They said it themselves, so it is no news.
    assert.equal(answersHeard().length, 0);
    await line.end();
  });

  it("does at once what is always approved, but asks about somebody whom the user has not named", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    const [card] = await pending();
    says.push(replyWithText(["Sent."]));
    await tap(card!, "always");
    await eventually(() => speech.spoken.includes("Sent."), "Dolphin to say it");
    await line.listens();

    says.push(send({ subject: "Here", body: "I am here." }), replyWithText(["That one is out too."]));
    speech.hear("Now mail priya@example.com that I am here");
    await eventually(() => speech.spoken.includes("That one is out too."), "the second one");
    assert.equal(sent(), 2);
    assert.equal(pendingIn(await cards()).length, 0);
    assert.deepEqual((await cards()).at(-1)?.approvals?.map(({ isAlways, outcome }) => [isAlways, outcome]), [[true, "done"]]);
    await line.listens();

    await line.say("And mail Ravi", send({ to: ["ravi@example.com"] }));
    const [stranger] = await pending();
    assert.equal(stranger?.scope, null);
    assert.equal(sent(), 2);
    await line.end();
  });

  it("sends it all the same when the user cuts in, and only once", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    const [card] = await pending();
    says.push(replyWithText(["Done, that is on its way to Priya right now."]), replyWithText(["Tea."]));
    await tap(card!, "approve");
    await eventually(() => speech.spoken.some((words) => words.startsWith("Done")), "Dolphin to begin");
    speech.hear("Wait, tea or coffee?");
    await eventually(() => speech.spoken.includes("Tea."), "the answer");
    // What it asked for has a result in all that the model reads.
    for (const { messages } of onCall) {
      const calls = messages.flatMap((message) => (message as { tool_calls?: { id: string }[] }).tool_calls ?? []);
      assert.equal(calls.length, messages.filter(({ role }) => role === "tool").length);
    }
    assert.equal(sent(), 1);
    await line.end();
  });

  it("keeps the question in the chat when the call ends, and does it there after a yes", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    await line.end();
    const [card] = await pending();
    await tap(card!, "approve");
    const [reply] = await eventually(async () => {
      const found = await cards();
      return found[0]?.status === "finished" && found;
    }, "the end of it");
    assert.equal(sent(), 1);
    assert.equal(reply?.approvals?.[0]?.outcome, "done");
    assert.equal(inChat.length, 0);
  });

  it("goes on with it on another server", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    const [card] = await pending();
    const other = await chat.startServer();
    line.socket.terminate();
    const again = await phone(line.callId, other.url);
    says.push(replyWithText(["Sent."]));
    await tap(card!, "approve");
    await eventually(() => speech.spoken.includes("Sent."), "Dolphin to say it on the other server");
    assert.equal(sent(), 1);
    await again.end();
    await other.app.close();
  });

  it("knows that typing something else has taken it away", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    await pending();
    await ask("POST", "/chat/messages", { id: randomUUID(), replyId: randomUUID(), text: "What is tea?" });
    await pending(0);
    await line.say("Is it sent?", replyWithText(["No, that one went away."]));
    assert.match(instructions(), /taken off their screen because they went on with something else, NOT done/);
    assert.equal(sent(), 0);
    await line.end();
  });

  it("says what went wrong when it was approved and did not work", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    const [card] = await pending();
    composio.answer = ({ tool }, response) => {
      if (tool !== "GMAIL_SEND_EMAIL") return false;
      response.writeHead(429).end();
      return true;
    };
    says.push(replyWithText(["That did not go out."]));
    await tap(card!, "approve");
    await eventually(() => speech.spoken.includes("That did not go out."), "Dolphin to say it");
    assert.match(answersHeard()[0] ?? "", /it did NOT work\. The app says: Not sent\./);
    await line.end();
  });

  it("reads mail on the line without asking, and keeps the call out of what is learned", async () => {
    await connect("gmail");
    composio.mails.push({ messageId: "m1", threadId: "t1", sender: "Ravi <ravi@example.com>", subject: "Lunch?", messageText: "Friday at one?", to: ADDRESS, messageTimestamp: new Date().toISOString(), labelIds: ["INBOX"] });
    const line = await phone();
    await line.say("Any new mail?", replyWithToolCalls([["search_mail", { query: "in:inbox" }]]), replyWithText(["Ravi asks about lunch. It was sent just now."]));
    assert.match(String(lastAsked().messages.at(-1)?.content), /Friday at one\?/);
    assert.deepEqual(await cards(), []);
    // A fact is saved while no mail is being looked at.
    await line.say(
      "Remember that I am vegetarian",
      replyWithToolCalls([["remember", { type: "semantic", category: "fact", key: "diet", value: "vegetarian", content: "I am vegetarian" }]]),
      replyWithText(["Got it, saved."]),
    );
    assert.equal((await chat.db.orm.public.Memory.where({ userId }).all()).length, 1);
    await line.end();
    const row = await eventually(async () => {
      const found = await chat.db.orm.public.ChatMessage.first({ id: line.callId });
      return found?.leaseExpiresAt === null && found;
    }, "the summary");
    assert.notEqual(row.sourceConnectionId, null);
  });

  const allowMail = async () => {
    const { id } = (await chat.db.orm.public.ConnectorConnection.where({ userId, connectorId: "gmail" }).all())[0]!;
    await chat.db.orm.public.ConnectorConnection.where({ id }).updateAndCount({ alwaysApproved: ["send"] });
  };

  it("does not send what is always approved once the user cuts in, while the chat is still busy", async () => {
    await connect("gmail");
    await allowMail();
    const line = await phone();
    await line.say("Hi, I am with priya@example.com");
    let finish = () => {};
    typed = (response) => {
      sendChunk(response, { content: "Tea is" });
      finish = () => replyWithText([" a drink."])(response);
    };
    await ask("POST", "/chat/messages", { id: randomUUID(), replyId: randomUUID(), text: "What is tea?" });
    await eventually(() => inChat.length === 1, "the typed question");
    says.push(send());
    speech.hear("Mail priya@example.com that I am late");
    await eventually(() => says.length === 0, "it to begin");
    await delay(700);
    says.push(replyWithText(["Okay, I left it."]));
    speech.hear("No wait, do not send it");
    await eventually(() => speech.spoken.includes("Okay, I left it."), "the answer");
    finish();
    await delay(1_500);
    assert.equal(sent(), 0);
    assert.deepEqual(await cards(), []);
    await line.end();
  });

  it("asks about each row that goes into a sheet", async () => {
    await connect("google_sheets");
    const line = await phone();
    const row = (what: string) =>
      replyWithToolCalls([["sheets_append_values", { spreadsheetId: "s1", range: "Sheet1", valueInputOption: "RAW", values: [[what]] }]]);
    await line.say("Add tea to my expenses", row("tea"));
    const [tea] = await pending();
    says.push(replyWithText(["Added."]));
    await tap(tea!, "approve");
    await eventually(() => speech.spoken.includes("Added."), "Dolphin to say it");
    await line.listens();
    await line.say("And rent", row("rent"));
    await pending();
    await line.end();
  });

  it("sends the changed mail only, also when the user had said yes to the first", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com and ravi@example.com", replyWithToolCalls([["send_mail", MAIL], ["send_mail", { ...MAIL, to: ["ravi@example.com"] }]]));
    const both = await pending(2);
    await tap(both[0]!, "approve");
    await line.say("How far is it?", replyWithText(["One is still on your screen."]));
    assert.match(instructions(), /approved, but NOT done before they have answered what else is on their screen/);
    await line.say("Send that one to Priya", send());
    await pending(1);
    await line.say("Make it thirty minutes", send({ body: "Thirty minutes late." }));
    says.push(replyWithText(["All out."]));
    for (const one of await pending(2)) await tap(one, "approve");
    await eventually(() => speech.spoken.includes("All out."), "Dolphin to say it");
    const mails = did("GMAIL_SEND_EMAIL").map((request) => JSON.stringify(request)).filter((request) => request.includes("priya@"));
    assert.equal(mails.length, 1);
    assert.match(mails[0] ?? "", /Thirty/);
    await line.end();
  });

  it("does not take a mail that was sent before for the one that was just asked for", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    says.push(replyWithText(["Sent."]));
    await tap((await pending())[0]!, "approve");
    await eventually(() => speech.spoken.includes("Sent."), "Dolphin to say it");
    await line.listens();
    await line.say("Now mail ravi@example.com too", replyWithText(["Done, it's sent."]), send({ to: ["ravi@example.com"] }));
    await pending();
    assert.equal(sent(), 1);
    await line.end();
  });

  it("keeps two things apart that only sound alike", async () => {
    await connect("gmail");
    await connect("google_calendar");
    const line = await phone();
    const gym = (day: string) => replyWithToolCalls([["create_event", { summary: "Gym", startDatetime: `2027-01-${day}T06:00:00`, eventDurationHour: 1 }]]);
    await line.say("Gym on Monday", gym("04"));
    await line.say("And on Wednesday", gym("06"));
    await line.say("Mail priya@example.com that I am late", send());
    await line.say("And mail her the address", send({ subject: "The address", body: "12 Lake Road" }));
    await pending(4);
    await line.end();
  });

  it("asks again about what was approved but never done, because the user typed something", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail both", replyWithToolCalls([["send_mail", MAIL], ["send_mail", { ...MAIL, to: ["ravi@example.com"] }]]));
    await tap((await pending(2))[0]!, "approve");
    says.push(replyWithText(["Priya's did not go out. Still want it?"]));
    await ask("POST", "/chat/messages", { id: randomUUID(), replyId: randomUUID(), text: "What is tea?" });
    await eventually(() => answersHeard().length === 1, "Dolphin to bring it up");
    assert.match(answersHeard()[0] ?? "", /priya@example\.com, Subject: Late: NOT done\. They had approved it/);
    assert.doesNotMatch(answersHeard()[0] ?? "", /ravi@/);
    assert.equal(sent(), 0);
    await line.end();
  });

  it("says that it is on the screen before it hangs up", async () => {
    await connect("gmail");
    const line = await phone();
    says.push(replyWithToolCalls([["send_mail", MAIL], ["endCall", {}]], { words: "Sure. Bye!" }));
    speech.hear("Mail priya@example.com that I am late, and bye");
    await eventually(() => line.heard.some(({ type }) => type === "ended"), "the end of the call");
    assert.match(speech.spoken.at(-1) ?? "", ON_SCREEN);
    await pending();
  });

  it("tells apart what is done at once and what waits, also when both come at once", async () => {
    await connect("gmail");
    await connect("google_calendar");
    await allowMail();
    const line = await phone();
    says.push(
      replyWithToolCalls([["send_mail", MAIL], ["send_mail", MAIL], ["create_event", { summary: "Call", startDatetime: "2027-01-04T17:00:00", eventDurationHour: 1 }]]),
      replyWithText(["The mail is out."]),
    );
    speech.hear("Mail priya@example.com and add the call");
    await eventually(() => speech.spoken.includes("The mail is out."), "the mail");
    assert.equal(sent(), 1);
    assert.equal((await pending())[0]?.app.id, "google_calendar");
    const told = lastAsked().messages.filter(({ role }) => role === "tool").map(({ content }) => JSON.parse(content).status);
    assert.deepEqual(told, ["under_way", "under_way", "waiting_for_approval"]);
    await line.end();
  });

  it("goes on with a question that an earlier call has left, and says when one of the chat is over", async () => {
    await connect("gmail");
    const first = await phone();
    await first.say("Mail priya@example.com that I am late", send());
    await pending();
    await first.end();
    const line = await phone();
    await line.say("Mail ravi@example.com too", send({ to: ["ravi@example.com"] }));
    await pending(2);
    assert.equal((await cards()).length, 1);

    // What the chat has asked is over, as when something else is typed there.
    typed = send({ to: ["kim@example.com"] });
    await ask("POST", "/chat/messages", { id: randomUUID(), replyId: randomUUID(), text: "Mail kim@example.com" });
    const [kim] = await pending();
    assert.equal(kim?.subject, "kim@example.com");
    await line.say("Mail ravi@example.com again", send({ to: ["ravi@example.com"] }), replyWithText(["It is on your screen, and Kim's is gone."]));
    assert.match(JSON.stringify(lastAsked().messages), /tookOffTheirScreen.*kim@example\.com/);
    assert.equal((await pending())[0]?.subject, "ravi@example.com");
    await line.end();
  });

  it("does not say that nothing was done when the tap on Approve came first", async () => {
    await connect("gmail");
    const line = await phone();
    await line.say("Mail priya@example.com that I am late", send());
    const [card] = await pending();
    says.push(
      (response) => void tap(card!, "approve").then(() => replyWithToolCalls([["dropCard", { id: card!.id }]])(response)),
      replyWithText(["Hmm."]),
      replyWithText(["It had gone out already."]),
    );
    speech.hear("No, forget about the mail");
    await eventually(() => answersHeard().length === 1, "Dolphin to be told");
    assert.match(answersHeard()[0] ?? "", /approved and done/);
    assert.match(JSON.stringify(onCall.map(({ messages }) => messages)), /Nothing like that is on their screen any more/);
    assert.equal(sent(), 1);
    await line.end();
  });

  it("notifies the user of a question that a call leaves, but not of an answer that is not in the chat", async () => {
    await connect("gmail");
    await chat.db.orm.public.PushToken.create({ id: randomUUID(), userId, token: `ExponentPushToken[${userId}]`, platform: "android", webKeys: null });
    const pushed: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | globalThis.Request, init?: RequestInit) => {
      if (!String(input).startsWith("https://exp.host/")) return realFetch(input, init);
      pushed.push(String(init?.body));
      return Response.json({ data: [{ status: "ok", id: randomUUID() }] });
    }) as typeof fetch;
    try {
      const line = await phone();
      await line.say("Mail priya@example.com that I am late", send());
      says.push(replyWithText(["Sent."]));
      await tap((await pending())[0]!, "approve");
      await eventually(() => speech.spoken.includes("Sent."), "Dolphin to say it");
      await line.listens();
      await delay(300);
      assert.deepEqual(pushed, []);

      await line.say("And ravi@example.com", send({ to: ["ravi@example.com"] }));
      await line.end();
      await eventually(() => pushed.length > 0, "the notification");
      assert.match(pushed.join(), /needs your approval/);
      assert.doesNotMatch(pushed.join(), /replied/);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("adds an event after a tap, and a changed one takes the place of the first", async () => {
    await connect("google_calendar");
    const line = await phone();
    const dentist = (hour: string) =>
      replyWithToolCalls([["create_event", { summary: "Dentist", startDatetime: `2027-01-04T${hour}:00:00`, eventDurationHour: 1 }]]);
    await line.say("Put the dentist on my calendar on Monday at five", dentist("17"));
    await line.say("Make it six", dentist("18"));
    const [card] = await pending();
    assert.equal(card?.card?.title, "Add this event?");
    assert.match(JSON.stringify(card?.card?.details), /6:00/);
    says.push(replyWithText(["It is on your calendar."]));
    await tap(card!, "approve");
    await eventually(() => speech.spoken.includes("It is on your calendar."), "Dolphin to say it");
    const made = composio.requests.filter(({ tool }) => tool.startsWith("GOOGLECALENDAR_CREATE"));
    assert.equal(made.length, 1);
    assert.match(JSON.stringify(made), /18:00/);
    await line.end();
  });

  it("offers few tools, only of connected apps, and says which are not", async () => {
    const line = await phone();
    await line.say("Hi there");
    const names = () => (lastAsked().tools ?? []).map((tool) => tool.function.name);
    assert.ok(!names().includes("send_mail"));
    assert.match(instructions(), /Not connected: Gmail, Google Calendar/);
    await line.say("Send a mail to priya@example.com", replyWithText(["Done, it's sent."]), replyWithText(["Sorry, I can't. Your Gmail is not connected."]));
    assert.deepEqual(await cards(), []);

    await connect("gmail");
    await connect("google_calendar");
    await line.say("And now?");
    assert.ok(["send_mail", "reply_mail", "create_event"].every((name) => names().includes(name)));
    assert.ok(!names().includes("draft_mail") && !names().includes("dropCard"));
    assert.ok(names().length <= 25, `${names().length} tools`);
    assert.match(instructions(), /Gmail \(asha@gmail\.com\)/);
    assert.doesNotMatch(instructions(), /cannot yet read or send email/);
    await line.end();
  });
});
