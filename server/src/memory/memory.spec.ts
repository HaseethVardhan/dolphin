import "reflect-metadata";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";

import { startTestDatabase } from "../testing/database.ts";
import { listen, replyWithJson } from "../testing/model-server.ts";
import { buildMemoryPromptSection } from "./memory-prompt.ts";
import { computeMemoryRankScore, normalizeMemoryKey } from "./memory.types.ts";

let database: Awaited<ReturnType<typeof startTestDatabase>>;
let db: typeof import("../prisma/db.ts").db;
let store: import("./memory.store.ts").MemoryStore;
let chatStore: import("../chat/chat.store.ts").ChatStore;
let jobs: import("./memory-jobs.service.ts").MemoryJobsService;
let model: Awaited<ReturnType<typeof listen>> | undefined;

/** Stands in for the model that the jobs in the background ask. */
async function answerJobs(answer: (system: string, prompt: string) => object | Promise<object>) {
  model?.stop();
  model = await listen(async (incoming, response) => {
    let body = "";
    for await (const chunk of incoming) body += chunk;
    const [system, prompt] = JSON.parse(body).messages;
    replyWithJson(response, await answer(system.content, prompt.content));
  });
  process.env.LLM_BASE_URL = model.url;
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL = "test-model";
}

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
    const { MemoryJobsService } = await import("./memory-jobs.service.ts");
    jobs = new MemoryJobsService(store, { db });
  });

  after(async () => {
    model?.stop();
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
    assert.ok(!history.rows.some((r) => r.id === msgId));

    // The writer of longer work and the next summary do not get to see it either.
    assert.ok(!(await chatStore.endOfChat(replyRow!)).some((r) => r.id === msgId));
    assert.ok(!(await chatStore.unsummarized(userA)).rows.some((r) => r.id === msgId));
    assert.ok(!(await store.getMessagesForEpisodes(userA)).some((r) => r.id === msgId));

    // Summary boundary: history skips messages covered by ChatSummary.
    const msgRow = await chatStore.find(userA, nextMsgId);
    const summary = { text: "Earlier chat summary", upTo: msgRow!.position };
    assert.equal(await chatStore.saveSummary(userA, null, summary, [nextMsgId]), true);
    const afterSummary = await chatStore.history(replyRow!);
    assert.equal(afterSummary.summary?.text, "Earlier chat summary");
    assert.ok(!afterSummary.rows.some((r) => r.position <= msgRow!.position));
  });

  it("deletes all data for a user on account deletion", async () => {
    const userId = randomUUID();
    await db.orm.public.UserProfile.upsert({
      create: { id: userId, email: "del@example.com", timezone: "Asia/Kolkata" },
      update: {},
    });
    await store.saveMemory(userId, { type: "semantic", key: "city", value: "Pune", content: "Lives in Pune" });
    await store.savePushToken(userId, "ExponentPushToken[test-delete-123]", "android");
    await chatStore.saveSummary(userId, null, { text: "Some summary", upTo: 1 }, []);
    await store.saveEpisodeProgress(userId, 1);
    await db.orm.public.Job.create({ id: randomUUID(), userId, replyId: randomUUID(), title: "Finding treks" });

    await store.deleteAllUserData(userId);
    assert.equal((await store.listActive(userId)).length, 0);
    assert.equal((await store.getPushTokens(userId)).length, 0);
    assert.equal(await store.getSummary(userId), null);
    assert.equal(await db.orm.public.EpisodeProgress.first({ userId }), null);
    assert.equal(await db.orm.public.Job.first({ userId }), null);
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

  it("reads the chat for episodes in batches, apart from its summary, and skips working replies", async () => {
    const userId = randomUUID();
    const seen: string[] = [];
    await answerJobs((system, prompt) => {
      seen.push(prompt);
      assert.match(system, /episodic memories/);
      return { episodes: [{ title: "Goa trip", summary: "Planned Goa", startedAt: "", endedAt: "" }] };
    });
    for (let turn = 0; turn < 15; turn += 1) {
      await db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "user", text: `Question ${turn}.` });
      await db.orm.public.ChatMessage.create({ id: randomUUID(), userId, role: "assistant", status: "working", text: `Draft ${turn}.` });
    }
    // Only the 15 messages of the user count, which are too few.
    await jobs.runEpisodes({ userId });
    assert.equal(seen.length, 0);

    await db.orm.public.ChatMessage.where({ userId, status: "working" }).updateAll({ status: "finished" });
    await jobs.runEpisodes({ userId });
    assert.equal(seen.length, 1);
    assert.match(seen[0] ?? "", /Question 0\..*Draft 4\./s);
    assert.doesNotMatch(seen[0] ?? "", /Question 5\./);
    assert.equal((await store.listEpisodic(userId))[0]?.content, "Planned Goa");
    // The next batch goes on from there, and the summary of the chat is not touched.
    assert.equal((await store.getMessagesForEpisodes(userId))[0]?.text, "Question 5.");
    assert.equal(await store.getSummary(userId), null);
  });

  it("takes what is forgotten out of the summary, even when the chat is summarized further meanwhile", async () => {
    const userId = randomUUID();
    const first = { text: "- Vegetarian\n- Lives in Pune", upTo: 10 };
    const second = { text: "- Vegetarian\n- Lives in Pune\n- Bought a phone", upTo: 20 };
    await chatStore.saveSummary(userId, null, first, []);
    let tries = 0;
    await answerJobs(async (_system, prompt) => {
      tries += 1;
      if (tries === 1) assert.equal(await chatStore.saveSummary(userId, first, second, []), true);
      const summary = prompt.split("Current summary of the chat:\n")[1]?.split("\n\n")[0] ?? "";
      return { summary: summary.replace("- Vegetarian\n", ""), episodes: [] };
    });

    await jobs.runScrub({ userId, forgottenTexts: ["Vegetarian"] });

    assert.equal(tries, 2);
    const saved = await store.getSummary(userId);
    assert.equal(saved?.text, "- Lives in Pune\n- Bought a phone");
    assert.equal(saved?.upTo, 20);
  });
});
