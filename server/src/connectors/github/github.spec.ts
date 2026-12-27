import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import { GITHUB_TOOLS } from "../../agent-core/tools/index.ts";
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

async function github() {
  return (await ask("GET", "/connectors")).body.connectors.find((c: { id: string }) => c.id === "github");
}

async function connect() {
  const { status: startStatus, body: startBody } = await ask("POST", "/connectors/github/start", { returnUrl: APP });
  assert.equal(startStatus, 200, JSON.stringify(startBody));
  const back = await fetch(startBody.url, { redirect: "manual" });
  const { attempt } = Object.fromEntries(new URL(back.headers.get("location") ?? "").searchParams);
  const { status, body } = await ask("POST", "/connectors/complete", { attempt });
  assert.equal(status, 200, JSON.stringify(body));
  await allowAll(ask, "github", body.connector.actions);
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

describe("connecting GitHub", () => {
  it("connects via GITHUB_GET_THE_AUTHENTICATED_USER and stores login", async () => {
    assert.deepEqual(await github(), {
      id: "github",
      name: "GitHub",
      status: "not_connected",
      account: null,
      newMailAlerts: false,
      actions: actionsOf("github", []),
    });
    await connect();
    assert.deepEqual(await github(), {
      id: "github",
      name: "GitHub",
      status: "active",
      account: "octoasha",
      newMailAlerts: false,
      actions: actionsOf("github", Object.keys(ACTIONS.github)),
    });
    assert.equal(did("GITHUB_GET_THE_AUTHENTICATED_USER").length, 1);
  });

  it("refuses new mail alerts on GitHub", async () => {
    await connect();
    const { status } = await ask("PATCH", "/connectors/github", { newMailAlerts: true });
    assert.equal(status, 403);
  });

  it("requires Composio callback verification in production", async () => {
    process.env.NODE_ENV = "production";
    process.env.WEB_APP_URL = "http://localhost:8081";
    const { body: startBody } = await ask("POST", "/connectors/github/start", { returnUrl: APP });
    const back = await fetch(startBody.url, { redirect: "manual" });
    const { attempt } = Object.fromEntries(new URL(back.headers.get("location") ?? "").searchParams);
    const { status, body } = await ask("POST", "/connectors/complete", { attempt });
    assert.equal(status, 403);
    assert.match(body.message, /GitHub cannot be connected yet/);
  });

  it("disconnects cleanly", async () => {
    await connect();
    assert.deepEqual((await ask("DELETE", "/connectors/github")).body, { isRevoked: true });
    assert.equal((await github()).status, "not_connected");
  });
});

describe("GitHub tools in chat", () => {
  it("gates all GitHub custom tools until connected", async () => {
    await say("List my GitHub repos");
    assert.doesNotMatch(asked[0], /"github_list_repositories"/);
    assert.match(asked[0], /connect GitHub under Connections/);

    await connect();
    await say("List my GitHub repos");
    const payload = asked.at(-1) ?? "";
    for (const tool of GITHUB_TOOLS) {
      assert.match(payload, new RegExp(`"${tool}"`), `expected ${tool} to be offered`);
    }
  });

  it("decodes Base64 README/file content, tails long job logs, and formats artifact downloads", async () => {
    await connect();
    const reply = await say(
      "Inspect repo and CI",
      call("github_get_repository_readme", { owner: "octoasha", repo: "dolphin" }),
      call("github_get_repository_content", { owner: "octoasha", repo: "dolphin", path: "index.ts" }),
      call("github_download_job_logs", { owner: "octoasha", repo: "dolphin", job_id: 99 }),
      call("github_download_artifact", { owner: "octoasha", repo: "dolphin", artifact_id: 601 }),
    );
    assert.equal(reply.status, "finished");

    const history = asked.slice(1).join("\n");
    assert.match(history, /# Dolphin\\\\nHello GitHub!/);
    assert.match(history, /console\.log\('hi'\);/);
    assert.match(history, /ERROR: test failed/);
    assert.match(history, /truncated/);
    assert.match(history, /build-output\.zip/);

    const row = await chat.db.orm.public.ChatMessage.first({ id: reply.id });
    assert.notEqual(row?.sourceConnectionId, null);
  });

  it("executes repo, issue, PR, and workflow operations directly and deduplicates creates", async () => {
    await connect();
    const reply = await say(
      "Run all GitHub tasks",
      call("github_find_repositories", { query: "dolphin" }),
      call("github_list_repositories", { visibility: "all" }),
      call("github_get_repository", { owner: "octoasha", repo: "dolphin" }),
      call("github_get_tree", { owner: "octoasha", repo: "dolphin", tree_sha: "main", recursive: true }),
      call("github_create_or_update_file", {
        owner: "octoasha",
        repo: "dolphin",
        path: "hello.txt",
        message: "Add hello",
        content: "hello",
      }),
      call("github_list_commits", { owner: "octoasha", repo: "dolphin" }),
      call("github_get_commit", { owner: "octoasha", repo: "dolphin", ref: "def456" }),
      call("github_create_issue", { owner: "octoasha", repo: "dolphin", title: "Bug" }),
      call("github_create_issue", { owner: "octoasha", repo: "dolphin", title: "Bug" }),
      call("github_get_issue", { owner: "octoasha", repo: "dolphin", issue_number: 42 }),
      call("github_update_issue", { owner: "octoasha", repo: "dolphin", issue_number: 42, state: "closed" }),
      call("github_create_issue_comment", { owner: "octoasha", repo: "dolphin", issue_number: 42, body: "Fixed" }),
      call("github_list_pull_requests", { owner: "octoasha", repo: "dolphin", state: "open" }),
      call("github_get_pull_request", { owner: "octoasha", repo: "dolphin", pull_number: 7 }),
      call("github_create_pull_request", { owner: "octoasha", repo: "dolphin", head: "feat", base: "main", title: "PR" }),
      call("github_create_pull_request", { owner: "octoasha", repo: "dolphin", head: "feat", base: "main", title: "PR" }),
      call("github_create_pull_request_review", { owner: "octoasha", repo: "dolphin", pull_number: 7, event: "APPROVE" }),
      call("github_merge_pull_request", { owner: "octoasha", repo: "dolphin", pull_number: 7, merge_method: "squash" }),
      call("github_dispatch_workflow", {
        owner: "octoasha",
        repo: "dolphin",
        workflow_id: "ci.yml",
        ref: "main",
        inputs: { env: "staging" },
      }),
      call("github_dispatch_workflow", {
        owner: "octoasha",
        repo: "dolphin",
        workflow_id: "ci.yml",
        ref: "main",
        inputs: { env: "staging" },
      }),
      call("github_dispatch_workflow", {
        owner: "octoasha",
        repo: "dolphin",
        workflow_id: "ci.yml",
        ref: "main",
        inputs: { env: "prod" },
      }),
      call("github_list_workflow_runs", { owner: "octoasha", repo: "dolphin" }),
      call("github_list_workflow_runs_for_workflow", { owner: "octoasha", repo: "dolphin", workflow_id: "ci.yml" }),
      call("github_get_workflow_run", { owner: "octoasha", repo: "dolphin", run_id: 501 }),
      call("github_get_workflow_run_job", { owner: "octoasha", repo: "dolphin", job_id: 99 }),
      call("github_cancel_workflow_run", { owner: "octoasha", repo: "dolphin", run_id: 501 }),
      call("github_rerun_workflow", { owner: "octoasha", repo: "dolphin", run_id: 501 }),
      call("github_rerun_failed_jobs", { owner: "octoasha", repo: "dolphin", run_id: 501 }),
      call("github_rerun_job", { owner: "octoasha", repo: "dolphin", job_id: 99 }),
      call("github_list_workflow_run_artifacts", { owner: "octoasha", repo: "dolphin", run_id: 501 }),
    );
    assert.equal(reply.status, "finished");
    assert.equal(did("GITHUB_CREATE_AN_ISSUE").length, 1); // deduplicated
    assert.equal(did("GITHUB_CREATE_A_PULL_REQUEST").length, 1); // deduplicated
    assert.equal(did("GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT").length, 2); // identical staging call deduplicated, prod allowed
    assert.equal(
      did("GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT")[0].arguments.inputs,
      JSON.stringify({ env: "staging" }),
    );
    assert.equal(
      did("GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT")[1].arguments.inputs,
      JSON.stringify({ env: "prod" }),
    );
    assert.equal(did("GITHUB_MERGE_A_PULL_REQUEST").length, 1);
    assert.equal(did("GITHUB_CANCEL_WORKFLOW_RUN").length, 1);
    assert.equal(did("GITHUB_RE_RUN_A_WORKFLOW").length, 1);
    assert.equal(did("GITHUB_RE_RUN_FAILED_JOBS_FROM_A_WORKFLOW_RUN").length, 1);
    assert.equal(did("GITHUB_RE_RUN_A_JOB_FROM_A_WORKFLOW_RUN").length, 1);

    const audits = await chat.db.orm.public.AuditLogEntry.where({ userId, connectorId: "github" }).all();
    assert.ok(audits.length >= 10);
  });

  it("commits only to a branch that is there, or makes it when the user wants a new one", async () => {
    await connect();
    const branches = new Set(["main", "dev"]);
    composio.answer = ({ tool, arguments: input }, response: ServerResponse) => {
      if (tool !== "GITHUB_LIST_COMMITS") return false;
      const isThere = input.sha === undefined || branches.has(String(input.sha));
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ data: isThere ? { commits: [{ sha: "head-of-main" }] } : {}, successful: isThere, error: isThere ? null : "Not Found", log_id: "l" }));
      return true;
    };
    const commit = (input: object) => call("github_create_or_update_file", { owner: "octoasha", repo: "dolphin", path: "a.md", message: "m", content: "hello", ...input });
    await say("Commit it", commit({ branch: "fix-typo" }));
    assert.match(asked.at(-1) ?? "", /There is no branch/);
    assert.equal(did("GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS").length, 0);

    await say("Commit it", commit({ branch: "dev" }), commit({ branch: "fix-typo", isNewBranch: true }));
    assert.deepEqual(did("GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS").map(({ arguments: input }) => [input.branch, input.content, input.isNewBranch]), [
      ["dev", Buffer.from("hello").toString("base64"), undefined],
      ["fix-typo", Buffer.from("hello").toString("base64"), undefined],
    ]);
    assert.deepEqual(did("GITHUB_CREATE_A_REFERENCE").map(({ arguments: input }) => [input.ref, input.sha]), [["refs/heads/fix-typo", "head-of-main"]]);
  });

  it("marks GitHub for reconnect when Composio reports the account ended", async () => {
    await connect();
    composio.answer = (_request, response: ServerResponse) => {
      for (const account of composio.accounts.values()) account.status = "EXPIRED";
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "expired", code: 9, slug: "x", status: 400, request_id: "r" } }));
      return true;
    };
    await say("List my repos", call("github_list_repositories", {}));
    assert.match(asked.at(-1) ?? "", /connected again/);
    assert.equal((await github()).status, "reconnect");
  });
});
