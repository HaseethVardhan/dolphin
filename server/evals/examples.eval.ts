import "reflect-metadata";

import { randomUUID } from "node:crypto";

import { NestFactory } from "@nestjs/core";

import { CONNECTOR_IDS } from "../src/connectors/catalog.ts";
import { startComposio } from "../src/testing/composio-server.ts";
import { startSignIn } from "../src/testing/sign-in.ts";

/**
 * Where the examples at the top of the landing page come from (`landing/examples.ts` in the app): the real server
 * and model do these tasks in pretend accounts, and it prints what Dolphin did, asked of the apps and said.
 * Needs `DATABASE_URL` of an empty, migrated database, and costs a few rupees.
 *
 *   npm run eval:examples -- [part of a task's name]
 */
const TASKS = {
  mail: "Meera asked about lunch on Saturday. If I’m free, tell her yes.",
  calendar: "Put my electricity bill in my calendar, on the day it’s due.",
  sheet: "Make a sheet of my unpaid bills from my mail, with the total.",
  post: "Post on LinkedIn about our first week, from my launch notes.",
  pull: "Open a pull request for my fix-login branch in tiffin-circle.",
};
const NOTES = `Launch notes: Tiffin Circle
- Home-cooked lunch boxes in Pune, cooked by neighbours
- Opened on 14 December 2026
- 212 boxes in the first week
- 14 home cooks. For 9 of them it is their first income of their own
- Biggest lesson: people reorder for the cook, not for the menu
- Next: Kothrud and Baner in January. Looking for more home cooks`;
const MAILS = [
  ["m1", "t1", "Meera Nair <meera@example.com>", "Lunch on Saturday?", "Hi Asha! Are you free for lunch this Saturday, 2 January, at 1? My treat. Meera"],
  ["m2", "t2", "City Power <bills@citypower.example>", "Your electricity bill for December", "Dear Asha Rao, your electricity bill of Rs 1,840 is due on 4 January 2027. Status: unpaid."],
  ["m3", "t3", "Fibre Home <care@fibrehome.example>", "Broadband invoice, December", "Hello Asha, your broadband invoice of Rs 1,062 is due on 6 January 2027. Status: unpaid."],
  ["m4", "t4", "Green Park Society <office@greenpark.example>", "Maintenance for January", "Dear resident, the maintenance of Rs 3,500 is due on 10 January 2027. Status: unpaid."],
  ["m5", "t5", "Weekend Reads <hello@reads.example>", "Five books for the holidays", "Here are five books for the long weekend."],
] as const;

const composio = await startComposio("asha@example.com");
composio.mails.push(
  ...MAILS.map(([messageId, threadId, sender, subject, messageText]) => ({
    messageId, threadId, sender, subject, messageText, to: "asha@example.com", messageTimestamp: new Date().toISOString(), labelIds: ["INBOX"],
  })),
);
const dentist = { id: "evt-9", summary: "Dentist", start: { dateTime: "2027-01-02T10:00:00+05:30" }, end: { dateTime: "2027-01-02T10:30:00+05:30" } };
const file = { id: "doc-notes", name: "Launch notes", mimeType: "application/vnd.google-apps.document" };
const REPOSITORY = { id: 1, name: "tiffin-circle", full_name: "asharao/tiffin-circle", owner: { login: "asharao" }, private: true, default_branch: "main" };
const OWN: Record<string, unknown> = {
  GOOGLECALENDAR_EVENTS_LIST: { kind: "calendar#events", summary: "Primary", timeZone: "Asia/Kolkata", items: [dentist] },
  GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS: { events: [{ ...dentist, calendarId: "asha@example.com" }], summary_view: [dentist], errors_by_calendar: {} },
  GOOGLECALENDAR_FIND_EVENT: { kind: "calendar#events", items: [dentist], event_data: { event_data: [dentist] } },
  GOOGLECALENDAR_FREE_BUSY_QUERY: { kind: "calendar#freeBusy", calendars: { primary: { busy: [{ start: "2027-01-02T04:30:00Z", end: "2027-01-02T05:00:00Z" }] } } },
  GOOGLECALENDAR_FIND_FREE_SLOTS: { kind: "calendar#freeBusy", calendars: { primary: { busy: [{ start: "2027-01-02T04:30:00Z", end: "2027-01-02T05:00:00Z" }], free: [{ start: "2027-01-02T05:00:00Z", end: "2027-01-02T18:30:00Z" }] } } },
  GOOGLEDRIVE_FIND_FILE: { files: [file] },
  GOOGLEDRIVE_GET_FILE_METADATA: file,
  GOOGLEDOCS_SEARCH_DOCUMENTS: { documents: [file] },
  GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT: { document_id: file.id, title: file.name, plain_text: NOTES, text: NOTES },
  GITHUB_GET_THE_AUTHENTICATED_USER: { login: "asharao", name: "Asha Rao" },
  GITHUB_FIND_REPOSITORIES: { total_count: 1, items: [REPOSITORY] },
  GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER: { repositories: [REPOSITORY] },
  GITHUB_GET_A_REPOSITORY: REPOSITORY,
  GITHUB_LIST_COMMITS: {
    commits: [
      { sha: "9f2c1ab", commit: { message: "Keep people signed in after a reload", author: { name: "Asha Rao", date: "2026-12-26T16:10:00Z" } } },
      { sha: "41d07ee", commit: { message: "Say what went wrong when a login fails", author: { name: "Asha Rao", date: "2026-12-26T14:02:00Z" } } },
    ],
  },
  GITHUB_LIST_PULL_REQUESTS: { pull_requests: [] },
  GOOGLEDOCS_GET_DOCUMENT_BY_ID: { documentId: file.id, title: file.name, text: NOTES },
};
composio.downloadBytes = Buffer.from(NOTES);
composio.downloadName = "Launch notes.txt";
composio.answer = ({ tool, arguments: input }, response) => {
  // What was written into the sheet is what can be read there.
  if (tool === "GOOGLESHEETS_VALUES_UPDATE") OWN.GOOGLESHEETS_VALUES_GET = { range: input.range, values: input.values };
  if (!(tool in OWN)) return false;
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ data: OWN[tool], successful: true, error: null, log_id: "log" }));
  return true;
};

const signIn = await startSignIn();
const { ChatModule } = await import("../src/chat/chat.module.ts");
const app = await NestFactory.create(ChatModule, { logger: ["error"] });
await app.listen(0, "127.0.0.1");
const url = await app.getUrl();

async function doTask(name: string, text: string) {
  const token = await signIn.signToken(randomUUID(), "1h");
  const ask = async (method: string, path: string, body?: object) => {
    const response = await fetch(url + path, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
    return response.json();
  };
  for (const id of CONNECTOR_IDS) {
    const { url: page } = await ask("POST", `/connectors/${id}/start`, { returnUrl: "http://localhost:8081/connections" });
    const back = new URL((await fetch(page, { redirect: "manual" })).headers.get("location")!);
    await ask("POST", "/connectors/complete", { attempt: back.searchParams.get("attempt") });
  }
  const before = composio.requests.length;
  const startedAt = Date.now();
  const replyId = randomUUID();
  await ask("POST", "/chat/messages", { id: randomUUID(), replyId, text, timeZone: "Asia/Kolkata" });
  let reply;
  do {
    await new Promise((resolve) => setTimeout(resolve, 250));
    ({ reply } = await ask("GET", `/chat/replies/${replyId}`));
    // The user would read these. Here they are printed below, with what was asked of the apps.
    const asked = reply.approvals?.find(({ status }: { status: string }) => status === "pending");
    if (asked) {
      console.log(`  approves "${asked.card.title}" ${JSON.stringify(asked.card.details)}`);
      ({ reply } = await ask("POST", `/chat/replies/${replyId}/approvals/${asked.id}`, { decision: "approve" }));
    }
  } while ((reply.status === "working" || reply.status === "waiting") && Date.now() - startedAt < 90_000);
  console.log(`\n=== ${name}: ${text}\n${reply.status} in ${((Date.now() - startedAt) / 1000).toFixed(1)} s`);
  for (const { tool, subject, status } of reply.steps) console.log(`  step ${tool} ${subject ?? ""} ${status}`);
  for (const { tool, arguments: input } of composio.requests.slice(before)) {
    if (!/PROFILE|GET_ABOUT|GET_CALENDAR$|LIST_CALENDARS/.test(tool)) console.log(`  asked ${tool} ${JSON.stringify(input).slice(0, 1_400)}`);
  }
  console.log(reply.text);
}

const wanted = process.argv[2] ?? "";
for (const [name, text] of Object.entries(TASKS)) if (name.includes(wanted)) await doTask(name, text);
await app.close();
process.exit(0);
