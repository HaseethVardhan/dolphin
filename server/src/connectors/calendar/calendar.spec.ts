import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import { actionsOf } from "../../approvals/policy.ts";
import { allowAll } from "../../testing/allow.ts";
import { startChatApp } from "../../testing/chat-app.ts";
import { startComposio } from "../../testing/composio-server.ts";
import { replyWithText, replyWithToolCalls, type Respond } from "../../testing/model-server.ts";

const APP = "http://localhost:8081/connections";
const ADDRESS = "asha@gmail.com";

let chat: Awaited<ReturnType<typeof startChatApp>>;
let composio: Awaited<ReturnType<typeof startComposio>>;
let app: INestApplication;
let url: string;
let userId: string;
let token: string;
let responses: Respond[];
let asked: string[];

before(async () => {
  chat = await startChatApp((body, response) => {
    asked.push(body);
    (responses.shift() ?? replyWithText(["Done."]))(response);
  });
  composio = await startComposio(ADDRESS);
  ({ app, url } = await chat.startServer());
});
after(async () => {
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
  composio.address = ADDRESS;
  composio.answer = undefined;
  composio.accounts.clear();
  composio.requests.length = 0;
});
afterEach(() => {
  delete process.env.NODE_ENV;
  delete process.env.WEB_APP_URL;
});

async function ask(method: string, path: string, body?: object, as = token) {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: { authorization: `Bearer ${as}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
    redirect: "manual",
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const calendarConnector = async () =>
  (await ask("GET", "/connectors")).body.connectors.find((c: { id: string }) => c.id === "google_calendar");

async function connect() {
  const { status: startStatus, body: startBody } = await ask("POST", "/connectors/google_calendar/start", {
    returnUrl: APP,
  });
  assert.equal(startStatus, 200, JSON.stringify(startBody));
  const back = await fetch(startBody.url, { redirect: "manual" });
  const { attempt } = Object.fromEntries(new URL(back.headers.get("location") ?? "").searchParams);
  const { status, body } = await ask("POST", "/connectors/complete", { attempt });
  assert.equal(status, 200, JSON.stringify(body));
  await allowAll(ask, "google_calendar", body.connector.actions);
}

async function say(text: string, ...steps: Respond[]) {
  responses.push(...steps);
  const replyId = randomUUID();
  const sent = await ask("POST", "/chat/messages", { id: randomUUID(), replyId, text, attachmentIds: [] });
  assert.ok(sent.status < 300, JSON.stringify(sent.body));
  for (let tries = 0; tries < 200; tries++) {
    const { reply } = (await ask("GET", `/chat/replies/${replyId}`)).body;
    if (reply.status !== "working") return reply;
    await delay(25);
  }
  throw new Error("The reply did not end");
}

const call = (name: string, input: object) => replyWithToolCalls([[name, input]]);
const did = (tool: string) => composio.requests.filter((request) => request.tool === tool);

describe("connecting Google Calendar", () => {
  it("connects via Composio and reads the primary calendar email instead of Gmail profile", async () => {
    assert.deepEqual(await calendarConnector(), {
      id: "google_calendar",
      name: "Google Calendar",
      status: "not_connected",
      account: null,
      newMailAlerts: false,
      actions: actionsOf("google_calendar", []),
    });
    await connect();
    assert.equal((await calendarConnector()).status, "active");
    assert.equal((await calendarConnector()).account, ADDRESS);
    assert.equal(did("GOOGLECALENDAR_GET_CALENDAR").length, 1);
    assert.equal(did("GMAIL_GET_PROFILE").length, 0);
  });

  it("refuses new mail alerts on Google Calendar", async () => {
    await connect();
    const { status } = await ask("PATCH", "/connectors/google_calendar", { newMailAlerts: true });
    assert.equal(status, 403);
  });

  it("disconnects and deletes the Composio account", async () => {
    await connect();
    assert.deepEqual((await ask("DELETE", "/connectors/google_calendar")).body, { isRevoked: true });
    assert.equal(composio.accounts.size, 0);
    assert.equal((await calendarConnector()).status, "not_connected");
  });
});

describe("Google Calendar tools in the chat", () => {
  it("offers no calendar tools until connected, then offers all custom tools", async () => {
    await say("What is on my calendar today?");
    assert.doesNotMatch(asked[0], /"list_events"/);
    assert.match(asked[0], /connect Google Calendar under Connections/);

    await connect();
    await say("What is on my calendar today?");
    const payload = asked.at(-1) ?? "";
    for (const tool of [
      "list_events",
      "list_all_calendar_events",
      "find_events",
      "get_event",
      "create_event",
      "quick_add_event",
      "patch_event",
      "delete_event",
      "list_event_instances",
      "move_event",
      "remove_event_attendee",
      "check_availability",
      "find_free_slots",
      "list_calendars",
      "get_calendar",
      "create_calendar",
      "update_calendar",
      "delete_calendar",
    ]) {
      assert.match(payload, new RegExp(`"${tool}"`), `expected ${tool} to be offered`);
    }
  });

  it("executes all event management tools directly when the user allows them for good", async () => {
    await connect();
    const reply = await say(
      "Manage my events with ravi@example.com",
      call("list_events", {
        timeMin: "2026-12-26T00:00:00Z",
        timeMax: "2026-12-28T00:00:00Z",
        singleEvents: true,
        eventTypes: ["default", "fromGmail"],
      }),
      call("list_all_calendar_events", { timeMin: "2026-12-26T00:00:00Z", timeMax: "2026-12-28T00:00:00Z" }),
      call("find_events", { query: "Dentist" }),
      call("get_event", { eventId: "evt-1" }),
      call("create_event", {
        summary: "Team Sync",
        startDatetime: "2026-12-27T10:00:00",
        endDatetime: "2026-12-27T11:00:00",
        attendees: ["ravi@example.com"],
        recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"],
      }),
      call("quick_add_event", { text: "Coffee tomorrow at 4pm" }),
      call("patch_event", { eventId: "evt-1", summary: "Patched Sync", rsvpResponse: "accepted" }),
      call("delete_event", { eventId: "evt-1" }),
      call("list_event_instances", { eventId: "evt-1" }),
      call("move_event", { eventId: "evt-1", destination: "work@group.calendar.google.com" }),
      call("remove_event_attendee", { eventId: "evt-1", attendeeEmail: "ravi@example.com" }),
    );
    assert.equal(reply.status, "finished");
    assert.equal(did("GOOGLECALENDAR_EVENTS_LIST").length, 1);
    assert.equal(did("GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS").length, 1);
    assert.equal(did("GOOGLECALENDAR_FIND_EVENT").length, 1);
    assert.equal(did("GOOGLECALENDAR_EVENTS_GET").length, 2); // Also to see who hears of the new name.
    assert.equal(did("GOOGLECALENDAR_CREATE_EVENT").length, 1);
    assert.equal(did("GOOGLECALENDAR_CREATE_EVENT")[0].arguments.create_meeting_room, false);
    assert.equal(did("GOOGLECALENDAR_QUICK_ADD").length, 1);
    assert.equal(did("GOOGLECALENDAR_PATCH_EVENT").length, 1);
    assert.equal(did("GOOGLECALENDAR_PATCH_EVENT")[0].arguments.timezone, undefined);
    assert.equal(did("GOOGLECALENDAR_DELETE_EVENT").length, 1);
    assert.equal(did("GOOGLECALENDAR_EVENTS_INSTANCES").length, 1);
    assert.equal(did("GOOGLECALENDAR_EVENTS_MOVE").length, 1);
    assert.equal(did("GOOGLECALENDAR_REMOVE_ATTENDEE").length, 1);

    const row = await chat.db.orm.public.ChatMessage.first({ id: reply.id });
    assert.notEqual(row?.sourceConnectionId, null);
    assert.doesNotMatch(asked.at(-1) ?? "", /"etag"|"display_url"|"composio_execution_message"/);
  });

  it("executes availability and calendar management tools directly", async () => {
    await connect();
    const reply = await say(
      "Check free time and manage calendars",
      call("check_availability", {
        timeMin: "2026-12-27T00:00:00Z",
        timeMax: "2026-12-28T00:00:00Z",
        items: ["primary"],
      }),
      call("find_free_slots", { timeMin: "2026-12-27T00:00:00Z", timeMax: "2026-12-28T00:00:00Z" }),
      call("list_calendars", {}),
      call("get_calendar", { calendarId: "primary" }),
      call("create_calendar", { summary: "Fitness" }),
      call("update_calendar", { calendarId: "cal-1@group.calendar.google.com", summary: "Health" }),
      call("delete_calendar", { calendarId: "cal-1@group.calendar.google.com" }),
    );
    assert.equal(reply.status, "finished");
    assert.equal(did("GOOGLECALENDAR_FREE_BUSY_QUERY").length, 1);
    assert.deepEqual(did("GOOGLECALENDAR_FREE_BUSY_QUERY")[0].arguments.items, [{ id: "primary" }]);
    assert.equal(did("GOOGLECALENDAR_FIND_FREE_SLOTS").length, 1);
    assert.equal(did("GOOGLECALENDAR_LIST_CALENDARS").length, 1);
    assert.equal(did("GOOGLECALENDAR_GET_CALENDAR").length, 2); // 1 during connect + 1 tool call
    assert.equal(did("GOOGLECALENDAR_CREATE_CALENDAR").length, 1);
    assert.equal(did("GOOGLECALENDAR_PATCH_CALENDAR").length, 1);
    assert.equal(did("GOOGLECALENDAR_CALENDARS_DELETE").length, 1);
  });

  it("lists each time that something comes, so that deleting one leaves the others", async () => {
    await connect();
    const timeMin = "2026-12-26T00:00:00+05:30";
    await say(
      "What is on?",
      call("list_events", { timeMin }),
      call("find_events", { query: "Standup", timeMin }),
      call("list_all_calendar_events", { timeMin, timeMax: "2026-12-28T00:00:00+05:30" }),
      call("list_events", { query: "Dentist" }),
      call("list_events", { timeMin, singleEvents: false }),
    );
    const [today, search, series] = did("GOOGLECALENDAR_EVENTS_LIST").map(({ arguments: input }) => [input.singleEvents, input.orderBy]);
    assert.deepEqual([today, search, series], [[true, "startTime"], [undefined, undefined], [false, undefined]]);
    assert.deepEqual([did("GOOGLECALENDAR_FIND_EVENT")[0].arguments.single_events, did("GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS")[0].arguments.single_events], [true, true]);
  });

  it("creates an event once when the model repeats the same create call in one request", async () => {
    await connect();
    const create = call("create_event", {
      summary: "Lunch",
      startDatetime: "2026-12-27T13:00:00",
      eventDurationHour: 1,
    });
    const reply = await say("Schedule Lunch tomorrow at 1pm", create, create);
    assert.equal(reply.status, "finished");
    assert.equal(did("GOOGLECALENDAR_CREATE_EVENT").length, 1);
    assert.match(asked.at(-1) ?? "", /already_done/);
  });

  it("marks Google Calendar as reconnect when the account expires", async () => {
    await connect();
    composio.answer = (_request, response: ServerResponse) => {
      for (const account of composio.accounts.values()) account.status = "EXPIRED";
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "x", code: 9, slug: "x", status: 400, request_id: "r" } }));
      return true;
    };
    await say("What is on my calendar?", call("list_events", {}));
    assert.match(asked.at(-1) ?? "", /connected again/);
    assert.equal((await calendarConnector()).status, "reconnect");
  });
});
