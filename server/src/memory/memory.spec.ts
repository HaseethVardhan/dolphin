import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { startTestDatabase } from "../testing/database.ts";
import { buildMemoryPromptSection } from "./memory-prompt.ts";
import { computeMemoryRankScore, normalizeMemoryKey } from "./memory.types.ts";

let database: Awaited<ReturnType<typeof startTestDatabase>>;
let db: typeof import("../prisma/db.ts").db;
let store: import("./memory.store.ts").MemoryStore;
let chatStore: import("../chat/chat.store.ts").ChatStore;

describe("memory system", { timeout: 60_000 }, () => {
  before(async () => {
    database = await startTestDatabase();
    ({ db } = await import("../prisma/db.ts"));
    const { EmbeddingsService } = await import("./embeddings.service.ts");
    const { PineconeService } = await import("./pinecone.service.ts");
    const { MemoryStore } = await import("./memory.store.ts");
    const { ChatStore } = await import("../chat/chat.store.ts");

    const embeddings = new EmbeddingsService();
    const pinecone = new PineconeService(embeddings);
    store = new MemoryStore({ db }, pinecone);
    chatStore = new ChatStore({ db });
  });

  after(async () => {
    await db.close();
    await database.stop();
  });

  it("normalizes semantic keys and computes 70/20/10 rank scores", () => {
    assert.equal(normalizeMemoryKey(" Food Diet! "), "food_diet");
    const now = new Date();
    const recent = computeMemoryRankScore(0.9, 5, now, now);
    const oldLow = computeMemoryRankScore(0.5, 1, new Date(now.getTime() - 90 * 86_400_000), now);
    assert.ok(recent > oldLow);
    assert.equal(Number(recent.toFixed(2)), 0.93); // 0.63 + 0.20 + 0.10
  });

  it("saves, pins, replaces across languages by key, and excludes expired semantic facts", async () => {
    const userId = randomUUID();
    const first = await store.saveMemory(userId, {
      type: "semantic",
      category: "preference",
      key: "diet",
      value: "vegetarian",
      content: "Main vegetarian hoon",
    });
    assert.equal(first.memory.pinned, true);

    // Same content is idempotent (no duplicate).
    const dup = await store.saveMemory(userId, {
      type: "semantic",
      category: "preference",
      key: "diet",
      value: "vegetarian",
      content: "Main vegetarian hoon",
    });
    assert.equal(dup.memory.id, first.memory.id);

    // New value with same key replaces the old memory.
    const replaced = await store.saveMemory(userId, {
      type: "semantic",
      category: "preference",
      key: "diet",
      value: "eggetarian",
      content: "Ab main ande khata hoon",
    });
    assert.equal(replaced.replacedId, first.memory.id);
    assert.equal(replaced.memory.replacesId, first.memory.id);

    // Expired fact is not loaded.
    await store.saveMemory(userId, {
      type: "semantic",
      category: "fact",
      key: "temp_hotel",
      value: "Taj",
      content: "Staying at Taj this weekend",
      pinned: true,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });

    const loaded = await store.loadAlwaysLoaded(userId);
    assert.equal(loaded.pinnedSemantic.length, 1);
    assert.equal(loaded.pinnedSemantic[0]?.content, "Ab main ande khata hoon");
  });

  it("saves procedural rules, replaces conflicting ones, and always loads them in prompt", async () => {
    const userId = randomUUID();
    const r1 = await store.saveMemory(userId, {
      type: "procedural",
      trigger: "always",
      content: "Give long detailed replies",
    });
    const replaced = await store.replaceProcedural(
      userId,
      r1.memory.id,
      "Keep replies short",
      "always",
    );
    assert.ok(replaced);

    const loaded = await store.loadAlwaysLoaded(userId);
    assert.equal(loaded.procedural.length, 1);
    assert.equal(loaded.procedural[0]?.content, "Keep replies short");

    const prompt = buildMemoryPromptSection(loaded);
    assert.match(prompt, /Keep replies short/);
  });

  it("saves and extends episodic memories and supports date-range search", async () => {
    const userId = randomUUID();
    const started = new Date("2026-12-20T09:00:00Z").toISOString();
    const ep1 = await store.saveEpisodic(
      userId,
      {
        title: "Goa trip",
        summary: "Started planning Goa trip for 12-15 Feb",
        startedAt: started,
        endedAt: new Date("2026-12-20T09:15:00Z").toISOString(),
      },
      [],
    );
    const ep2 = await store.saveEpisodic(
      userId,
      {
        title: "Goa trip",
        summary: "Dates final (12-15 Feb), hotel book karna baaki",
        startedAt: started,
        endedAt: new Date("2026-12-20T09:30:00Z").toISOString(),
        outcome: "hotel book karna baaki",
        extendEpisodeId: ep1.id,
      },
      [],
    );
    assert.equal(ep2.id, ep1.id);

    const hits = await store.searchMemories(userId, {
      query: "Goa",
      type: "episodic",
      fromDate: "2026-12-19T00:00:00Z",
      toDate: "2026-12-21T00:00:00Z",
    });
    assert.equal(hits.length, 1);
    assert.match(hits[0]!.content, /hotel book karna baaki/);

    // Episodic memories are NOT pre-injected into the always-loaded system prompt.
    const loaded = await store.loadAlwaysLoaded(userId);
    const prompt = buildMemoryPromptSection(loaded);
    assert.doesNotMatch(prompt, /Goa trip/);
  });

  it("handles one-shot, repeating, topic, and approval reminders", async () => {
    const userId = randomUUID();
    const past = new Date(Date.now() - 60_000).toISOString();

    const oneShot = await store.saveMemory(userId, {
      type: "prospective",
      kind: "remind",
      triggerType: "time",
      dueAt: past,
      content: "Book Goa hotel",
    });
    const repeating = await store.saveMemory(userId, {
      type: "prospective",
      kind: "task",
      triggerType: "time",
      dueAt: past,
      repeatRule: "FREQ=DAILY",
      needsApproval: false,
      content: "Summarise yesterday's chat",
    });
    const approvalTask = await store.saveMemory(userId, {
      type: "prospective",
      kind: "task",
      triggerType: "time",
      dueAt: past,
      needsApproval: true,
      content: "Send invoice email",
    });
    assert.equal(approvalTask.memory.reminder?.status, "waiting_approval");

    const approved = await store.updateReminder(userId, approvalTask.memory.id, "approve");
    assert.equal(approved?.reminder?.status, "pending");

    const due = await store.claimDueReminders(new Date());
    const dueIds = new Set(due.map((d) => d.memoryId));
    assert.ok(dueIds.has(oneShot.memory.id));
    assert.ok(dueIds.has(repeating.memory.id));
    assert.ok(dueIds.has(approvalTask.memory.id));

    // One-shot is now done; repeating moved forward to tomorrow!
    const allReminders = await store.listReminders(userId);
    const oneShotAfter = allReminders.find((r) => r.id === oneShot.memory.id);
    const repeatingAfter = allReminders.find((r) => r.id === repeating.memory.id);
    assert.equal(oneShotAfter?.reminder?.status, "done");
    assert.equal(repeatingAfter?.reminder?.status, "pending");
    assert.ok(new Date(repeatingAfter!.reminder!.dueAt!) > new Date());

    // Topic reminder is found by search and marked done.
    const topic = await store.saveMemory(userId, {
      type: "prospective",
      kind: "remind",
      triggerType: "topic",
      content: "Ask about passport renewal for Goa",
    });
    const topicHits = await store.searchMemories(userId, { query: "passport" });
    assert.equal(topicHits.length, 1);
    assert.equal(topicHits[0]?.id, topic.memory.id);
    const afterTopic = (await store.listReminders(userId)).find((r) => r.id === topic.memory.id);
    assert.equal(afterTopic?.reminder?.status, "done");
  });

  it("forgets full version chains, hides source messages from AI while keeping them in chat, and isolates users", async () => {
    const userA = randomUUID();
    const userB = randomUUID();
    const msgId = randomUUID();
    const replyId = randomUUID();
    const nextMsgId = randomUUID();
    const nextReplyId = randomUUID();

    await chatStore.send(userA, { id: msgId, replyId, text: "I am vegetarian" }, randomUUID());
    await chatStore.send(userA, { id: nextMsgId, replyId: nextReplyId, text: "Hi again" }, randomUUID());

    const v1 = await store.saveMemory(
      userA,
      { type: "semantic", key: "diet", value: "veg", content: "Vegetarian" },
      [msgId],
    );
    const v2 = await store.saveMemory(
      userA,
      { type: "semantic", key: "diet", value: "egg", content: "Eats eggs" },
      [msgId],
    );

    // User B cannot delete User A's memory.
    const bAttempt = await store.forgetMemories(userB, [v2.memory.id]);
    assert.deepEqual(bAttempt.deletedIds, []);

    const forgotten = await store.forgetMemories(userA, [v2.memory.id]);
    assert.equal(forgotten.deletedIds.length, 2);
    assert.ok(forgotten.deletedIds.includes(v1.memory.id));
    assert.ok(forgotten.deletedIds.includes(v2.memory.id));
    assert.deepEqual(forgotten.hiddenMessageIds, [msgId]);

    // Visible in chat UI page, hidden from LLM history.
    const page = await chatStore.page(userA, { limit: 10 });
    assert.ok(page.rows.some((r) => r.id === msgId));
    const replyRow = await chatStore.find(userA, nextReplyId);
    const history = await chatStore.history(replyRow!);
    assert.ok(!history.some((r) => r.id === msgId));

    // Summary boundary: history skips messages covered by ChatSummary.
    const msgRow = await chatStore.find(userA, nextMsgId);
    await store.saveSummary(userA, "Earlier chat summary", nextMsgId, msgRow!.position);
    const afterSummary = await chatStore.history(replyRow!);
    assert.ok(!afterSummary.some((r) => r.position <= msgRow!.position));
  });

  it("deletes all data for a user on account deletion", async () => {
    const userId = randomUUID();
    await db.orm.public.UserProfile.upsert({
      create: { id: userId, email: "del@example.com", timezone: "Asia/Kolkata" },
      update: {},
    });
    await store.saveMemory(userId, { type: "semantic", key: "city", value: "Pune", content: "Lives in Pune" });
    await store.savePushToken(userId, "ExponentPushToken[test-delete-123]", "android");
    await store.saveSummary(userId, "Some summary", randomUUID(), 1);

    await store.deleteAllUserData(userId);
    assert.equal((await store.listActive(userId)).length, 0);
    assert.equal((await store.getPushTokens(userId)).length, 0);
    assert.equal(await store.getSummary(userId), null);
    assert.equal(await db.orm.public.UserProfile.first({ id: userId }), null);
  });

  it("interprets naive dueAt in user timezone and treats date-only toDate as end of day", async () => {
    const userId = randomUUID();
    await db.orm.public.UserProfile.upsert({
      create: { id: userId, email: "tz@example.com", timezone: "Asia/Kolkata" },
      update: { timezone: "Asia/Kolkata" },
    });

    const reminder = await store.saveMemory(userId, {
      type: "prospective",
      kind: "remind",
      triggerType: "time",
      dueAt: "2026-12-26T18:00:00",
      content: "Call mom",
    });
    assert.equal(reminder.memory.reminder?.dueAt, "2026-12-26T12:30:00.000Z");

    await store.saveEpisodic(
      userId,
      {
        title: "Evening dinner",
        summary: "Booked dinner in Goa",
        startedAt: "2026-12-20T18:00:00.000Z",
        endedAt: "2026-12-20T19:00:00.000Z",
      },
      [],
    );
    const hits = await store.searchMemories(userId, {
      query: "dinner",
      type: "episodic",
      fromDate: "2026-12-20",
      toDate: "2026-12-20",
    });
    assert.equal(hits.length, 1);
  });

  it("prevents stale summary overwrites and skips working replies when summarising", async () => {
    const userId = randomUUID();
    const u1 = randomUUID();
    const r1 = randomUUID();
    await chatStore.send(userId, { id: u1, replyId: r1, text: "Hello" }, randomUUID());

    // Open `working` reply should be skipped by getUnsummarisedMessages.
    const unsummarised = await store.getUnsummarisedMessages(userId);
    assert.equal(unsummarised.messages.length, 1);
    assert.equal(unsummarised.messages[0]?.id, u1);

    // Save initial summary, then simulate concurrent update.
    const savedInitial = await store.saveSummary(userId, "Initial summary", u1, 1, null);
    assert.equal(savedInitial, true);
    const current = await store.getSummary(userId);
    assert.ok(current);

    await new Promise((resolve) => setTimeout(resolve, 10));
    await store.updateSummaryText(userId, "Scrubbed summary");

    // Stale write using the old updatedAt timestamp must be rejected.
    const savedStale = await store.saveSummary(userId, "Stale overwrite", u1, 2, current.updatedAt);
    assert.equal(savedStale, false);
    assert.equal((await store.getSummary(userId))?.summary, "Scrubbed summary");
  });
});
