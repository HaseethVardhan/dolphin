import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import { startChatApp } from "../../testing/chat-app.ts";
import { startComposio } from "../../testing/composio-server.ts";
import { replyWithText, replyWithToolCalls, type Respond } from "../../testing/model-server.ts";
import { GOOGLE_MAPS_ENABLED } from "../catalog.ts";

const APP = "http://localhost:8081/connections";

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
  composio = await startComposio();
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

async function connectMaps() {
  const started = await ask("POST", "/connectors/google_maps/start", { returnUrl: APP });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const back = await fetch(started.body.url, { redirect: "manual" });
  const attempt = new URL(back.headers.get("location") ?? "").searchParams.get("attempt");
  const done = await ask("POST", "/connectors/complete", { attempt });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return done.body.connector;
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

const did = (tool: string) => composio.requests.filter((request) => request.tool === tool);

describe("Google Maps hidden while disabled", { skip: GOOGLE_MAPS_ENABLED }, () => {
  it("hides google_maps from /connectors, rejects direct access, and omits it from model prompt and tools", async () => {
    const list = (await ask("GET", "/connectors")).body.connectors;
    assert.equal(
      list.some((c: { id: string }) => c.id === "google_maps"),
      false,
    );

    const start = await ask("POST", "/connectors/google_maps/start", { returnUrl: APP });
    assert.equal(start.status, 400);

    const photo = await ask("GET", "/connectors/google_maps/photo?ref=places/a/photos/b");
    assert.equal(photo.status, 404);

    const reply = await say("Best biryani in Vizag?");
    assert.equal(reply.status, "finished");
    assert.doesNotMatch(asked[0], /Google Maps/i);
    assert.doesNotMatch(asked[0], /maps_text_search/);
    assert.equal(reply.places, undefined);
    assert.equal(reply.route, undefined);
  });
});

describe("Google Maps connector", { skip: !GOOGLE_MAPS_ENABLED }, () => {
  it("lists google_maps, connects via Composio, and disconnects cleanly", async () => {
    const beforeList = (await ask("GET", "/connectors")).body.connectors;
    const mapsBefore = beforeList.find((c: { id: string }) => c.id === "google_maps");
    assert.deepEqual(mapsBefore, {
      id: "google_maps",
      name: "Google Maps",
      status: "not_connected",
      account: null,
      newMailAlerts: false,
    });

    const connected = await connectMaps();
    assert.equal(connected.id, "google_maps");
    assert.equal(connected.status, "active");
    assert.equal(connected.account, "Google Maps");
    assert.equal(did("GOOGLE_MAPS_TEXT_SEARCH").length, 1);

    const disconnected = await ask("DELETE", "/connectors/google_maps");
    assert.deepEqual(disconnected.body, { isRevoked: true });
    const afterList = (await ask("GET", "/connectors")).body.connectors;
    assert.equal(afterList.find((c: { id: string }) => c.id === "google_maps").status, "not_connected");
  });

  it("requires callback verification in production", async () => {
    process.env.NODE_ENV = "production";
    process.env.WEB_APP_URL = "http://localhost:8081";
    const started = await ask("POST", "/connectors/google_maps/start", { returnUrl: APP });
    const back = await fetch(started.body.url, { redirect: "manual" });
    const attempt = new URL(back.headers.get("location") ?? "").searchParams.get("attempt");
    const done = await ask("POST", "/connectors/complete", { attempt });
    assert.equal(done.status, 403);
    assert.match(done.body.message, /Composio callback verification/);
  });

  it("gates maps_* tools until connected and executes all 7 tools with previews", async () => {
    await say("Best biryani in Vizag?");
    assert.doesNotMatch(asked[0], /"maps_text_search"/);
    assert.doesNotMatch(asked[0], /"GOOGLE_MAPS_PLACE_PHOTO"/);
    assert.match(asked[0], /connect Google Maps under Connections/);

    await connectMaps();
    composio.requests.length = 0;

    const reply = await say(
      "Find biryani and cafes in Vizag, details, route, matrix, and geocode",
      replyWithToolCalls([
        ["maps_text_search", { textQuery: "best biryani restaurants in Vizag", fieldMask: "   " }],
        ["maps_nearby_search", { latitude: 17.7143, longitude: 83.3237, radius: 1500, includedTypes: ["cafe"] }],
        ["maps_get_place_details", { name: "places/ChIJ_biryani_1" }],
        ["maps_get_route", { origin_address: "Vizag Station", destination_address: "RK Beach", travel_mode: "DRIVE" }],
        [
          "maps_compute_route_matrix",
          {
            origins: [{ address: "Vizag Station" }],
            destinations: [{ address: "RK Beach" }, { address: "Kailasagiri" }],
            travelMode: "DRIVE",
          },
        ],
        ["maps_geocode_address", { address_query: "Visakhapatnam, India" }],
        ["maps_geocode_location", { latitude: 17.7143, longitude: 83.3237 }],
      ]),
      replyWithText(["Here are the top spots and directions."]),
    );

    assert.equal(reply.status, "finished");
    assert.equal(did("GOOGLE_MAPS_TEXT_SEARCH").length, 1);
    assert.equal(did("GOOGLE_MAPS_NEARBY_SEARCH").length, 1);
    assert.equal(did("GOOGLE_MAPS_GET_PLACE_DETAILS").length, 1);
    assert.equal(did("GOOGLE_MAPS_GET_ROUTE").length, 1);
    assert.equal(did("GOOGLE_MAPS_COMPUTE_ROUTE_MATRIX").length, 1);
    assert.equal(did("GOOGLE_MAPS_GEOCODE_ADDRESS_WITH_QUERY").length, 1);
    assert.equal(did("GOOGLE_MAPS_GEOCODE_LOCATION").length, 1);

    assert.equal(did("GOOGLE_MAPS_GET_ROUTE")[0].arguments.units, "METRIC");
    assert.equal(did("GOOGLE_MAPS_COMPUTE_ROUTE_MATRIX")[0].arguments.units, "METRIC");
    assert.match(String(did("GOOGLE_MAPS_TEXT_SEARCH")[0].arguments.fieldMask), /location/);
    assert.match(String(did("GOOGLE_MAPS_GET_PLACE_DETAILS")[0].arguments.fieldMask), /reviews/);

    const toolOutput = asked.at(-1) ?? "";
    assert.doesNotMatch(toolOutput, /photo_2/);
    assert.doesNotMatch(toolOutput, /authorAttributions/);
    assert.doesNotMatch(toolOutput, /\\"periods\\"/);
    assert.match(toolOutput, /\\"openNow\\":true/);

    assert.ok(Array.isArray(reply.places) && reply.places.length >= 2);
    assert.equal(reply.places[0].name, "Paradise Biryani");
    assert.equal(reply.places[0].lat, 17.7211);
    assert.equal(reply.places[0].photoRef, "places/ChIJ_biryani_1/photos/photo_abc123");
    assert.deepEqual(reply.route, {
      origin: "Vizag Station",
      destination: "RK Beach",
      travelMode: "DRIVE",
      distanceText: "6.4 km",
      durationText: "19 mins",
      mapsUrl: "https://www.google.com/maps/dir/?api=1&origin=Vizag+Station&destination=RK+Beach&travelmode=driving",
    });

    assert.deepEqual(
      reply.steps.map(({ tool, status }: { tool: string; status: string }) => [tool, status]),
      [
        ["maps_text_search", "done"],
        ["maps_nearby_search", "done"],
        ["maps_get_place_details", "done"],
        ["maps_get_route", "done"],
        ["maps_compute_route_matrix", "done"],
        ["maps_geocode_address", "done"],
        ["maps_geocode_location", "done"],
      ],
    );

    const row = await chat.db.orm.public.ChatMessage.first({ id: reply.id });
    assert.notEqual(row?.sourceConnectionId, null);
  });

  it("serves valid place photos, rejects invalid photo references, and checks auth", async () => {
    const unauth = await fetch(`${url}/connectors/google_maps/photo?ref=places/a/photos/b`);
    assert.equal(unauth.status, 401);

    await connectMaps();
    const bad = await ask("GET", "/connectors/google_maps/photo?ref=../evil");
    assert.equal(bad.status, 400);

    const ok = await fetch(`${url}/connectors/google_maps/photo?ref=places/ChIJ_biryani_1/photos/photo_abc123&maxWidth=160`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("content-type"), "image/png");
    assert.equal(ok.headers.get("x-content-type-options"), "nosniff");
    const bytes = Buffer.from(await ok.arrayBuffer());
    assert.ok(bytes.length > 0);
  });
});
