import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import { LINKEDIN_TOOLS } from "../../agent-core/tools/index.ts";
import { ACTIONS, actionsOf } from "../../approvals/policy.ts";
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

async function linkedin() {
  return (await ask("GET", "/connectors")).body.connectors.find((c: { id: string }) => c.id === "linkedin");
}

async function connect() {
  const { status: startStatus, body: startBody } = await ask("POST", "/connectors/linkedin/start", { returnUrl: APP });
  assert.equal(startStatus, 200, JSON.stringify(startBody));
  const back = await fetch(startBody.url, { redirect: "manual" });
  const { attempt } = Object.fromEntries(new URL(back.headers.get("location") ?? "").searchParams);
  const { status, body } = await ask("POST", "/connectors/complete", { attempt });
  assert.equal(status, 200, JSON.stringify(body));
  await allowAll(ask, "linkedin", body.connector.actions);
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

describe("connecting LinkedIn", () => {
  it("connects via LINKEDIN_WHO_AM_I and stores display name", async () => {
    assert.deepEqual(await linkedin(), {
      id: "linkedin",
      name: "LinkedIn",
      status: "not_connected",
      account: null,
      newMailAlerts: false,
      actions: actionsOf("linkedin", []),
    });
    await connect();
    assert.deepEqual(await linkedin(), {
      id: "linkedin",
      name: "LinkedIn",
      status: "active",
      account: "Asha Rao",
      newMailAlerts: false,
      actions: actionsOf("linkedin", Object.keys(ACTIONS.linkedin)),
    });
    assert.equal(did("LINKEDIN_WHO_AM_I").length, 1);
  });

  it("refuses new mail alerts on LinkedIn", async () => {
    await connect();
    const { status } = await ask("PATCH", "/connectors/linkedin", { newMailAlerts: true });
    assert.equal(status, 403);
  });

  it("requires Composio callback verification in production", async () => {
    process.env.NODE_ENV = "production";
    process.env.WEB_APP_URL = "http://localhost:8081";
    const { body: startBody } = await ask("POST", "/connectors/linkedin/start", { returnUrl: APP });
    const back = await fetch(startBody.url, { redirect: "manual" });
    const { attempt } = Object.fromEntries(new URL(back.headers.get("location") ?? "").searchParams);
    const { status, body } = await ask("POST", "/connectors/complete", { attempt });
    assert.equal(status, 403);
    assert.match(body.message, /callback verification/);
  });

  it("disconnects cleanly", async () => {
    await connect();
    assert.deepEqual((await ask("DELETE", "/connectors/linkedin")).body, { isRevoked: true });
    assert.equal((await linkedin()).status, "not_connected");
  });
});

describe("LinkedIn tools in chat", () => {
  it("gates all 18 LinkedIn custom tools until connected", async () => {
    assert.equal(LINKEDIN_TOOLS.length, 18);

    await say("Post to LinkedIn");
    assert.doesNotMatch(asked[0], /"linkedin_create_post"/);
    assert.match(asked[0], /connect LinkedIn under Connections/);

    await connect();
    await say("Post to LinkedIn");
    const payload = asked.at(-1) ?? "";
    for (const tool of LINKEDIN_TOOLS) {
      assert.match(payload, new RegExp(`"${tool}"`), `expected ${tool} to be offered`);
    }
  });

  it("executes all 18 LinkedIn operations directly, tags memory source, and deduplicates creates", async () => {
    await connect();
    const file = { name: "asset.bin", s3key: "uploads/asset.bin", mimetype: "image/jpeg" };
    const reply = await say(
      "Run all LinkedIn tasks",
      call("linkedin_who_am_i", {}),
      call("linkedin_get_my_info", {}),
      call("linkedin_get_person", { person_id: "yrZCpj2Z12" }),
      call("linkedin_get_company_info", { role: "ADMINISTRATOR", count: 10, start: 0, state: "APPROVED" }),
      call("linkedin_create_post", { author: "urn:li:person:person123", commentary: "Hello LinkedIn!" }),
      call("linkedin_create_post", { author: "urn:li:person:person123", commentary: "Hello LinkedIn!" }),
      call("linkedin_create_article_share", {
        author: "urn:li:person:person123",
        visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
        specificContent: {
          "com.linkedin.ugc.ShareContent": {
            shareCommentary: { text: "Great read" },
            shareMediaCategory: "ARTICLE",
            media: [{ originalUrl: "https://example.com/article", status: "READY", title: { text: "Article" } }],
          },
        },
      }),
      call("linkedin_create_article_share", {
        author: "urn:li:person:person123",
        visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
        specificContent: {
          "com.linkedin.ugc.ShareContent": {
            shareCommentary: { text: "Great read" },
            shareMediaCategory: "ARTICLE",
            media: [{ originalUrl: "https://example.com/article", status: "READY", title: { text: "Article" } }],
          },
        },
      }),
      call("linkedin_upload_image", { file }),
      call("linkedin_upload_video", { video_url: "https://example.com/video.mp4" }),
      call("linkedin_upload_document", { document_url: "https://example.com/deck.pdf" }),
      call("linkedin_create_video_post", {
        video_urn: "urn:li:video:vid123",
        commentary: "Watch this",
        title: "Demo",
      }),
      call("linkedin_create_comment", {
        actor: "urn:li:person:person123",
        target_urn: "urn:li:share:7001",
        object: "urn:li:share:7001",
        message: { text: "Nice post!" },
      }),
      call("linkedin_create_comment", {
        actor: "urn:li:person:person123",
        target_urn: "urn:li:share:7001",
        object: "urn:li:share:7001",
        message: { text: "Nice post!" },
      }),
      call("linkedin_get_post_content", { post_id: "urn:li:share:7001" }),
      call("linkedin_list_reactions", { entity: "urn:li:share:7001", count: 5 }),
      call("linkedin_get_share_stats", { organizational_entity: "urn:li:organization:987654" }),
      call("linkedin_get_network_size", { organization_id: "987654" }),
      call("linkedin_get_org_page_stats", { organization: "urn:li:organization:987654" }),
      call("linkedin_delete_comment", { entity_urn: "urn:li:share:7001", comment_id: "comment-1" }),
      call("linkedin_delete_post", { share_id: "urn:li:share:7001" }),
    );
    assert.equal(reply.status, "finished");

    assert.equal(did("LINKEDIN_WHO_AM_I").length, 2); // 1 during connect + 1 in chat
    assert.equal(did("LINKEDIN_GET_MY_INFO").length, 1);
    assert.equal(did("LINKEDIN_GET_PERSON").length, 1);
    assert.equal(did("LINKEDIN_GET_COMPANY_INFO").length, 1);
    assert.equal(did("LINKEDIN_CREATE_LINKED_IN_POST").length, 1); // deduplicated
    assert.equal(did("LINKEDIN_CREATE_ARTICLE_OR_URL_SHARE").length, 1); // deduplicated
    assert.equal(did("LINKEDIN_UPLOAD_IMAGE").length, 1);
    assert.equal(did("LINKEDIN_UPLOAD_VIDEO").length, 1);
    assert.equal(did("LINKEDIN_UPLOAD_DOCUMENT").length, 1);
    assert.equal(did("LINKEDIN_CREATE_VIDEO_POST").length, 1);
    assert.equal(did("LINKEDIN_CREATE_COMMENT_ON_POST").length, 1); // deduplicated
    assert.equal(did("LINKEDIN_GET_POST_CONTENT").length, 1);
    assert.equal(did("LINKEDIN_LIST_REACTIONS").length, 1);
    assert.equal(did("LINKEDIN_GET_SHARE_STATS").length, 1);
    assert.equal(did("LINKEDIN_GET_NETWORK_SIZE").length, 1);
    assert.equal(did("LINKEDIN_GET_ORG_PAGE_STATS").length, 1);
    assert.equal(did("LINKEDIN_DELETE_COMMENT").length, 1);
    assert.equal(did("LINKEDIN_DELETE_LINKED_IN_POST").length, 1);

    const row = await chat.db.orm.public.ChatMessage.first({ id: reply.id });
    assert.notEqual(row?.sourceConnectionId, null);

    const audits = (await chat.db.orm.public.AuditLogEntry.where({ userId, connectorId: "linkedin" }).all()).filter(({ action }) => action !== "always_approve");
    assert.equal(audits.length, 9);
    const videoAudit = audits.find((entry) => entry.action === "create_video_post");
    assert.deepEqual(videoAudit?.targetIds, ["urn:li:ugcPost:7003"]);
  });

  it("rejects non-HTTP(S) URLs on article share and media URL uploads", async () => {
    await connect();
    await say(
      "Share invalid URLs",
      call("linkedin_upload_video", { video_url: "ftp://example.com/video.mp4" }),
      call("linkedin_upload_document", { document_url: "javascript:alert(1)" }),
      call("linkedin_create_article_share", {
        author: "urn:li:person:person123",
        visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
        specificContent: {
          "com.linkedin.ugc.ShareContent": {
            shareCommentary: { text: "Bad URL" },
            shareMediaCategory: "ARTICLE",
            media: [{ originalUrl: "ftp://example.com/article", status: "READY" }],
          },
        },
      }),
    );
    assert.equal(did("LINKEDIN_UPLOAD_VIDEO").length, 0);
    assert.equal(did("LINKEDIN_UPLOAD_DOCUMENT").length, 0);
    assert.equal(did("LINKEDIN_CREATE_ARTICLE_OR_URL_SHARE").length, 0);
  });

  it("rejects passing both file and URL (or neither) to video and document uploads", async () => {
    await connect();
    const file = { name: "clip.mp4", s3key: "uploads/clip.mp4", mimetype: "video/mp4" };
    await say(
      "Upload media",
      call("linkedin_upload_video", { file, video_url: "https://example.com/video.mp4" }),
      call("linkedin_upload_video", {}),
      call("linkedin_upload_document", { document_url: "https://example.com/a.pdf", file }),
    );
    assert.equal(did("LINKEDIN_UPLOAD_VIDEO").length, 0);
    assert.equal(did("LINKEDIN_UPLOAD_DOCUMENT").length, 0);
    assert.match(asked.slice(1).join("\n"), /not both/);
  });

  it("marks LinkedIn for reconnect when Composio reports the account ended", async () => {
    await connect();
    composio.answer = (_request, response: ServerResponse) => {
      for (const account of composio.accounts.values()) account.status = "EXPIRED";
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "expired", code: 9, slug: "x", status: 400, request_id: "r" } }));
      return true;
    };
    await say("Who am I on LinkedIn?", call("linkedin_who_am_i", {}));
    assert.match(asked.at(-1) ?? "", /connected again/);
    assert.equal((await linkedin()).status, "reconnect");
  });
});
