import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { INestApplication } from "@nestjs/common";

import { DOCS_TOOLS, DRIVE_TOOLS, SHEETS_TOOLS } from "../agent-core/tools/index.ts";
import { allowAll } from "../testing/allow.ts";
import { startChatApp } from "../testing/chat-app.ts";
import { startComposio } from "../testing/composio-server.ts";
import { replyWithText, replyWithToolCalls, type Respond } from "../testing/model-server.ts";
import { dayOf } from "../usage/limits.ts";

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
  composio.downloadBytes = Buffer.from("Hello from Google Drive");
  composio.downloadContentLength = undefined;
  composio.downloadMime = "text/plain";
  composio.downloadName = "note.txt";
  composio.accounts.clear();
  composio.requests.length = 0;
});
afterEach(() => {
  delete process.env.NODE_ENV;
  delete process.env.WEB_APP_URL;
  delete process.env.FILES_PER_DAY;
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

async function connector(id: string) {
  return (await ask("GET", "/connectors")).body.connectors.find((c: { id: string }) => c.id === id);
}

async function connect(id: "google_drive" | "google_docs" | "google_sheets") {
  const { status: startStatus, body: startBody } = await ask("POST", `/connectors/${id}/start`, { returnUrl: APP });
  assert.equal(startStatus, 200, JSON.stringify(startBody));
  const back = await fetch(startBody.url, { redirect: "manual" });
  const { attempt } = Object.fromEntries(new URL(back.headers.get("location") ?? "").searchParams);
  const { status, body } = await ask("POST", "/connectors/complete", { attempt });
  assert.equal(status, 200, JSON.stringify(body));
  await allowAll(ask, id, body.connector.actions);
}

async function say(text: string, ...steps: Respond[]) {
  responses.push(...steps);
  const replyId = randomUUID();
  const sent = await ask("POST", "/chat/messages", { id: randomUUID(), replyId, text, attachmentIds: [] });
  assert.ok(sent.status < 300, JSON.stringify(sent.body));
  return ended(replyId);
}

async function ended(replyId: string) {
  for (let tries = 0; tries < 200; tries++) {
    const { reply } = (await ask("GET", `/chat/replies/${replyId}`)).body;
    if (reply.status !== "working") return reply;
    await delay(25);
  }
  throw new Error("The reply did not end");
}

const call = (name: string, input: object) => replyWithToolCalls([[name, input]]);
const did = (tool: string) => composio.requests.filter((request) => request.tool === tool);

describe("connecting Google Drive, Docs, and Sheets", () => {
  it("connects Drive via GOOGLEDRIVE_GET_ABOUT, and does not say whose Docs and Sheets are", async () => {
    await connect("google_drive");
    const drive = await connector("google_drive");
    assert.equal(drive.status, "active");
    assert.equal(drive.account, ADDRESS);
    assert.equal(did("GOOGLEDRIVE_GET_ABOUT").length, 1);

    await connect("google_docs");
    const docs = await connector("google_docs");
    assert.equal(docs.status, "active");
    assert.equal(docs.account, "Google Docs");
    assert.equal(did("GOOGLEDOCS_SEARCH_DOCUMENTS").length, 1);

    await connect("google_sheets");
    const sheets = await connector("google_sheets");
    assert.equal(sheets.status, "active");
    assert.equal(sheets.account, "Google Sheets");
    assert.equal(did("GOOGLESHEETS_SEARCH_SPREADSHEETS").length, 1);
  });

  it("refuses new mail alerts on Drive, Docs, and Sheets", async () => {
    await connect("google_drive");
    await connect("google_docs");
    await connect("google_sheets");
    for (const id of ["google_drive", "google_docs", "google_sheets"]) {
      const { status } = await ask("PATCH", `/connectors/${id}`, { newMailAlerts: true });
      assert.equal(status, 403);
    }
  });

  it("requires Composio callback proof in production for Docs and Sheets", async () => {
    process.env.NODE_ENV = "production";
    process.env.WEB_APP_URL = "http://localhost:8081";
    const { body: startBody } = await ask("POST", "/connectors/google_docs/start", { returnUrl: APP });
    const back = await fetch(startBody.url, { redirect: "manual" });
    const { attempt } = Object.fromEntries(new URL(back.headers.get("location") ?? "").searchParams);
    const { status, body } = await ask("POST", "/connectors/complete", { attempt });
    assert.equal(status, 403);
    assert.match(body.message, /Google Docs cannot be connected yet/);
  });

  it("disconnects Drive cleanly", async () => {
    await connect("google_drive");
    assert.deepEqual((await ask("DELETE", "/connectors/google_drive")).body, { isRevoked: true });
    assert.equal((await connector("google_drive")).status, "not_connected");
  });

  it("takes Dolphin off the list at Google only with the last app, because that ends all of them", async () => {
    await connect("google_drive");
    await connect("google_docs");
    composio.revoked.length = 0;
    assert.deepEqual((await ask("DELETE", "/connectors/google_docs")).body, { isRevoked: true });
    assert.equal(composio.revoked.length, 0);
    assert.equal(composio.accounts.size, 1, "Composio has forgotten it all the same");
    assert.equal((await connector("google_drive")).status, "active");
    await ask("DELETE", "/connectors/google_drive");
    assert.equal(composio.revoked.length, 1);
  });

  it("lets go of all apps at once when the user deletes everything, also while Composio is away", async () => {
    await connect("google_drive");
    await connect("google_docs");
    await say("Make a folder", call("drive_create_folder", { name: "Reports" }));
    await ask("POST", "/connectors/google_sheets/start", { returnUrl: APP });
    const accounts = [...composio.accounts.keys()].sort();
    assert.equal(accounts.length, 3);
    composio.isAway = true;
    assert.ok((await ask("DELETE", "/memory/account")).status < 300);
    const { AccountDeletion, AuditLogEntry, ConnectionAttempt, ConnectorConnection } = chat.db.orm.public;
    const left = [await AuditLogEntry.where({ userId }).all(), await ConnectionAttempt.where({ userId }).all(), await ConnectorConnection.where({ userId }).all()];
    assert.deepEqual(left, [[], [], []]);
    const deletion = await AccountDeletion.first({ userId });
    assert.deepEqual([[...(deletion?.vendorConnectionIds ?? [])].sort(), deletion?.isAccount], [accounts, false]);
    composio.isAway = false;
  });
});

describe("Google Drive, Docs, and Sheets tools in chat", () => {
  it("gates all Drive, Docs, and Sheets custom tools until connected", async () => {
    await say("Find my files");
    assert.doesNotMatch(asked[0], /"drive_find_file"/);
    assert.doesNotMatch(asked[0], /"docs_search_documents"/);
    assert.doesNotMatch(asked[0], /"sheets_search_spreadsheets"/);

    await connect("google_drive");
    await connect("google_docs");
    await connect("google_sheets");
    await say("Find my files");
    const payload = asked.at(-1) ?? "";
    // The others are found by a search, see `find-app-tool.ts`.
    for (const tool of ["drive_find_file", "docs_search_documents", "sheets_append_values", "findAppTool"]) {
      assert.match(payload, new RegExp(`"${tool}"`), `expected ${tool} to be offered`);
    }
    assert.doesNotMatch(payload, /"sheets_create_chart"/);
  });

  it("executes Drive, Docs, and Sheets operations directly, tags sourceConnectionId, and deduplicates creates", async () => {
    await connect("google_drive");
    await connect("google_docs");
    await connect("google_sheets");

    const reply = await say(
      "Work on my Drive, Docs, and Sheets, and share with ravi@example.com",
      call("drive_find_file", { q: "name contains 'Budget'" }),
      call("drive_create_folder", { name: "Reports" }),
      call("drive_create_folder", { name: "Reports" }),
      call("drive_move_file", { file_id: "file-1", add_parents: "folder-1" }),
      call("drive_create_permission", { file_id: "file-1", type: "user", role: "reader", email_address: "ravi@example.com" }),
      call("docs_create_document", { title: "Summary" }),
      call("docs_create_document", { title: "Summary" }),
      call("docs_get_document_plaintext", { document_id: "doc-1" }),
      call("docs_insert_text", { document_id: "doc-1", text_to_insert: "Hello", append_to_end: true }),
      call("sheets_create_spreadsheet", { title: "Tracker" }),
      call("sheets_get_values", { spreadsheet_id: "sheet-1", range: "Sheet1!A1:B2" }),
      call("sheets_append_values", {
        spreadsheetId: "sheet-1",
        range: "Sheet1!A:B",
        valueInputOption: "USER_ENTERED",
        values: [["Coffee", "40"]],
      }),
    );

    assert.equal(reply.status, "finished");
    assert.equal(did("GOOGLEDRIVE_FIND_FILE").length, 1);
    assert.equal(did("GOOGLEDRIVE_CREATE_FOLDER").length, 1); // deduplicated
    assert.equal(did("GOOGLEDRIVE_MOVE_FILE").length, 1);
    assert.equal(did("GOOGLEDRIVE_CREATE_PERMISSION").length, 1);
    assert.equal(did("GOOGLEDOCS_CREATE_DOCUMENT").length, 1); // deduplicated
    assert.equal(did("GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT").length, 1);
    assert.equal(did("GOOGLEDOCS_INSERT_TEXT_ACTION").length, 1);
    assert.equal(did("GOOGLESHEETS_CREATE_GOOGLE_SHEET1").length, 1);
    assert.equal(did("GOOGLESHEETS_VALUES_GET").length, 1);
    assert.equal(did("GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND").length, 1);

    const row = await chat.db.orm.public.ChatMessage.first({ id: reply.id });
    assert.notEqual(row?.sourceConnectionId, null);
  });

  const row = (words: string) => call("sheets_append_values", { spreadsheetId: "s", range: "Bills!A:B", valueInputOption: "RAW", values: [[words]] });
  const rows = () => did("GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND").map(({ arguments: input }) => (input.values as string[][])[0]?.[0]);

  it("adds a row once, also when the reply is paused in the middle or written again", async () => {
    await connect("google_sheets");
    let finish = () => {};
    composio.answer = ({ tool }, response) => {
      if (!tool.endsWith("VALUES_APPEND")) return false;
      finish = () => {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ data: { updates: { updatedRows: 1 } }, successful: true, error: null, log_id: "l" }));
      };
      return true;
    };
    responses.push(row("500"));
    const id = randomUUID();
    await ask("POST", "/chat/messages", { id: randomUUID(), replyId: id, text: "Add 500", attachmentIds: [] });
    for (let tries = 0; tries < 200 && rows().length === 0; tries++) await delay(25);
    await ask("POST", `/chat/replies/${id}/pause`, {});
    finish();
    await delay(100);
    composio.answer = undefined;
    responses.push(row("500"));
    await ask("POST", `/chat/replies/${id}/resume`, {});
    await ended(id);
    assert.deepEqual(rows(), ["500"]);
    assert.match(asked.at(-1) ?? "", /already_done/);

    responses.push(row("500"));
    const again = randomUUID();
    await ask("POST", `/chat/replies/${id}/replace`, { id: again });
    await ended(again);
    assert.deepEqual(rows(), ["500"]);
  });

  it("adds two of the same when one reply asks for two, and makes two files of one name with different words", async () => {
    await connect("google_sheets");
    await connect("google_drive");
    const file = (text_content: string) => call("drive_create_file_from_text", { file_name: "Notes", text_content });
    await say("Add it twice", row("500"), row("500"), row("600"), file("one"), file("two"), file("two"));
    assert.deepEqual(rows(), ["500", "500", "600"]);
    assert.deepEqual(did("GOOGLEDRIVE_CREATE_FILE_FROM_TEXT").map(({ arguments: input }) => input.text_content), ["one", "two"]);
  });

  it("says that the Drive is full, and not to try again in a minute", async () => {
    await connect("google_drive");
    composio.answer = ({ tool }, response) => {
      if (tool !== "GOOGLEDRIVE_CREATE_FOLDER") return false;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ data: {}, successful: false, error: "The user's Drive storage quota has been exceeded.", log_id: "l" }));
      return true;
    };
    await say("Make a folder", call("drive_create_folder", { name: "Reports" }));
    assert.match(asked.at(-1) ?? "", /storage is full/);
  });
});

describe("how much Dolphin may ask the apps", () => {
  const find = (nth: number): [string, object] => ["drive_find_file", { q: `file ${nth}` }];

  it("looks up 40 things for one reply, and then says so", async () => {
    await connect("google_drive");
    const steps = Array.from({ length: 6 }, (_, step) => replyWithToolCalls(Array.from({ length: 8 }, (_, nth) => find(step * 8 + nth))));
    await say("Find all of them", ...steps);
    assert.equal(did("GOOGLEDRIVE_FIND_FILE").length, 40);
    assert.match(asked.at(-1) ?? "", /as often as one reply allows/);
    await say("One more", replyWithToolCalls([find(1)]));
    assert.equal(did("GOOGLEDRIVE_FIND_FILE").length, 41);
  });
});

describe("files that Dolphin opens in Drive, Docs and Sheets", () => {
  const kept = () => chat.db.orm.public.Attachment.where({ userId }).all();
  const filesOfToday = async () => (await chat.db.orm.public.Usage.first({ userId, day: dayOf(), kind: "files" }))?.used ?? 0;

  it("gives the model what is in them, and keeps none", async () => {
    await connect("google_drive");
    await connect("google_docs");
    await connect("google_sheets");
    composio.downloadName = "notes.txt";
    composio.downloadBytes = Buffer.from("The rent is 24,000 rupees");

    for (const step of [
      call("drive_download_file", { fileId: "file-1" }),
      call("drive_export_workspace_file", { fileId: "doc-1", mimeType: "text/plain" }),
      call("docs_export_document_as_pdf", { file_id: "doc-1" }),
      call("sheets_export_drive_file", { file_id: "sheet-1", mime_type: "text/csv" }),
      call("sheets_export_sheet_as_pdf", { spreadsheet_id: "sheet-1", sheet_id: 0 }),
    ]) {
      await say("What is the rent?", step);
      const result = JSON.stringify(JSON.parse(asked.at(-1) ?? "").messages.at(-1));
      assert.match(result, /The rent is 24,000 rupees/);
      assert.doesNotMatch(result, /attachmentId/);
    }
    assert.deepEqual(await kept(), []);
    assert.equal(await filesOfToday(), 5);
  });

  it("gives the model only the start of a long one, and says so", async () => {
    await connect("google_drive");
    composio.downloadBytes = Buffer.from(`${"word ".repeat(5_000)}THE END`);
    await say("What does it say?", call("drive_download_file", { fileId: "file-1" }));
    assert.match(asked.at(-1) ?? "", /only the start of it/);
    assert.doesNotMatch(asked.at(-1) ?? "", /THE END/);
  });

  it("refuses one of more than 20 MB", async () => {
    await connect("google_drive");
    composio.downloadContentLength = 20 * 1024 * 1024 + 1;
    await say("Open the huge file", call("drive_download_file", { fileId: "huge-1" }));
    assert.match(asked.at(-1) ?? "", /20 MB/);
    assert.equal(await filesOfToday(), 0);
  });

  it("opens no more than a day allows, also when the model asks for many at once", async () => {
    await connect("google_drive");
    process.env.FILES_PER_DAY = "2";
    await say(
      "Open all of them",
      replyWithToolCalls(Array.from({ length: 5 }, (_, index): [string, unknown] => ["drive_download_file", { fileId: `file-${index}` }])),
    );
    assert.equal(await filesOfToday(), 2);
    const results = JSON.stringify(JSON.parse(asked.at(-1) ?? "").messages.slice(-5));
    assert.equal(results.match(/Hello from Google Drive/g)?.length, 2);
    assert.equal(results.match(/as many files as one day allows/g)?.length, 3);

    const before = did("GOOGLEDRIVE_DOWNLOAD_FILE").length;
    await say("And one more", call("drive_download_file", { fileId: "file-9" }));
    // Composio is not even asked.
    assert.equal(did("GOOGLEDRIVE_DOWNLOAD_FILE").length, before);
    assert.match(asked.at(-1) ?? "", /as many files as one day allows/);
  });

  it("handles null optional fields in export responses and refuses unsupported file types", async () => {
    await connect("google_drive");
    composio.answer = ({ tool }, response) => {
      if (tool !== "GOOGLEDRIVE_EXPORT_GOOGLE_WORKSPACE_FILE") return false;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          successful: true,
          error: null,
          log_id: "l",
          data: {
            file_id: null,
            display_url: null,
            size_bytes: null,
            file: {
              name: "binary.bin",
              mimetype: "application/octet-stream",
              s3url: `${composio.url}/download/binary.bin`,
            },
          },
        }),
      );
      return true;
    };
    composio.downloadBytes = Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04]);
    composio.downloadMime = "application/octet-stream";

    await say("Export unsupported file", call("drive_export_workspace_file", { fileId: "doc-1", mimeType: "application/zip" }));
    assert.match(asked.at(-1) ?? "", /cannot be read/);
    const rows = await chat.db.orm.public.Attachment.where({ userId }).all();
    assert.equal(rows.length, 0);
  });

  it("does not reuse a stale Drive email for Docs when Drive needs reconnection", async () => {
    await connect("google_drive");
    const driveRow = await chat.db.orm.public.ConnectorConnection.first({ userId, connectorId: "google_drive" });
    assert.ok(driveRow);
    await chat.db.orm.public.ConnectorConnection.where({ id: driveRow.id }).updateAndCount({ status: "reconnect" });

    await connect("google_docs");
    const docs = await connector("google_docs");
    assert.equal(docs.status, "active");
    assert.equal(docs.account, "Google Docs");
  });

  it("refuses downloads that redirect to an insecure HTTP address", async () => {
    await connect("google_drive");
    composio.answer = ({ tool }, response) => {
      if (tool !== "GOOGLEDRIVE_DOWNLOAD_FILE") return false;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          successful: true,
          error: null,
          log_id: "l",
          data: {
            id: "file-1",
            downloaded_file_content: {
              name: "redirected.txt",
              mimetype: "text/plain",
              s3url: `${composio.url}/redirect-evil`,
            },
          },
        }),
      );
      return true;
    };
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input, init) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target.endsWith("/redirect-evil")) {
        return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } });
      }
      return origFetch(input, init);
    }) as typeof fetch;
    try {
      await say("Download redirecting file", call("drive_download_file", { fileId: "file-1" }));
      assert.match(asked.at(-1) ?? "", /insecure download address/);
      const rows = await chat.db.orm.public.Attachment.where({ userId }).all();
      assert.equal(rows.length, 0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
