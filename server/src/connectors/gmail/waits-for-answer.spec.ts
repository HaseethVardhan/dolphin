import "reflect-metadata";

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import type { ServerResponse } from "node:http";

import { Logger } from "@nestjs/common";

import { listen, replyWithJson } from "../../testing/model-server.ts";
import type { ConnectionRow } from "../connection.service.ts";
import type { ReplyInfo } from "../reply-info.ts";
import type { Mail } from "./gmail-client.ts";
import { GmailService } from "./gmail.service.ts";

interface About {
  from: string;
  subject: string;
  text: string;
}

const mail = (from: string, more: Partial<Mail> = {}): Mail => ({
  messageId: from, threadId: from, from, to: [], cc: [], subject: "Hello", date: "", text: "Are you coming?", isUnread: true, isDraft: false, files: [], ...more,
});

describe("Which mails wait for an answer", () => {
  let server: Awaited<ReturnType<typeof listen>>;
  let asked: About[][];
  let answer: (response: ServerResponse, about: About[]) => void;
  before(async () => {
    Logger.overrideLogger(false);
    server = await listen(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      const { questions } = JSON.parse(body) as { questions: Record<string, { instructions: { about: About } }> };
      const about = Object.values(questions).map(({ instructions }) => instructions.about);
      asked.push(about);
      answer(response, about);
    });
    process.env.SARVAM_API_KEY = "test-key";
    process.env.SARVAM_DECISIONS_URL = server.url;
  });
  after(() => {
    server.stop();
    delete process.env.SARVAM_API_KEY;
    delete process.env.SARVAM_DECISIONS_URL;
  });
  beforeEach(() => (asked = []));

  async function search(mails: Mail[], signal = new AbortController().signal) {
    const row = { id: "c1", userId: "u1", vendorConnectionId: "a1", externalAccount: "asha@example.com" } as ConnectionRow;
    const info = { requestId: "r1", userMessages: [], signal, onUse: async () => {} } as ReplyInfo;
    const gmail = new GmailService(undefined as never, undefined as never, { search: async () => mails } as never);
    return (await gmail.open(row, info).search({ query: "in:inbox" })) as { mails: { from: string; waitsForAnswer?: string }[] };
  }
  const likely = (...numbers: number[]) => (response: ServerResponse) =>
    // As the real one gives it, with a name for each question.
    void response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ answers: Object.fromEntries(numbers.map((noul, index) => [`q${index}`, { noul }])) }));

  it("says it of each mail that the user got, and asks nothing about their own", async () => {
    answer = likely(0.97, 0.03, 0.5);
    const { mails } = await search([
      mail("Priya <priya@example.com>"),
      mail("Asha <asha@example.com>"),
      mail("Shop <no-reply@shop.example>", { text: "x".repeat(5_000) }),
      mail("Ravi <ravi@example.com>", { isDraft: true }),
      mail("Meera <meera@example.com>"),
    ]);
    assert.deepEqual(mails.map(({ waitsForAnswer }) => waitsForAnswer), ["yes", undefined, "no", undefined, "maybe"]);
    assert.ok(!("waitsForAnswer" in mails[1]!));
    assert.deepEqual(asked.map((all) => all.map(({ from }) => from)), [["Priya <priya@example.com>", "Shop <no-reply@shop.example>", "Meera <meera@example.com>"]]);
    assert.equal(asked[0]?.[1]?.text.length, 1_500);
  });

  it("finds the mails all the same when Prism fails, is slow, or is not there", async () => {
    const found = async () => (await search([mail("Priya <priya@example.com>")])).mails;
    const plain = [{ messageId: "Priya <priya@example.com>", threadId: "Priya <priya@example.com>", from: "Priya <priya@example.com>", subject: "Hello", date: "", isUnread: true, starts: "Are you coming?" }];
    answer = (response) => void response.writeHead(400).end("{}");
    assert.deepEqual(await found(), plain);
    answer = (response) => replyWithJson(response, { nothing: "of use" });
    assert.deepEqual(await found(), plain);

    answer = () => {};
    const startedAt = Date.now();
    assert.deepEqual(await found(), plain);
    assert.ok(Date.now() - startedAt < 3_000);

    const before = asked.length;
    process.env.SARVAM_DECISIONS_URL = "off";
    assert.deepEqual(await found(), plain);
    process.env.SARVAM_DECISIONS_URL = server.url;
    answer = () => assert.fail("There is nothing to ask");
    assert.deepEqual((await search([])).mails, []);
    assert.equal(asked.length, before);
  });
});
