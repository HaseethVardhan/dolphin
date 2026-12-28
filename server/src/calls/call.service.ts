import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { waitUntil } from "@prisma/compute";
import type { ModelMessage } from "ai";

import {
  advance,
  isHidden,
  openCalls,
  type ReplyProgress,
  runAgent,
  type SpeakingStyle,
  type ToolOutput,
  WAITING_FOR_APPROVAL,
  withOutputs,
} from "../agent-core/index.ts";
import { type Approval, approvalsOf, isOnHold, isPending } from "../approvals/approval.ts";
import { ApprovalService } from "../approvals/approval.service.ts";
import { ApprovalStore, type Wanted } from "../approvals/approval.store.ts";
import { actionOf } from "../approvals/policy.ts";
import { type MessageRow, progressOf } from "../chat/chat-message.ts";
import { ChatService } from "../chat/chat.service.ts";
import { ChatStore } from "../chat/chat.store.ts";
import { saveEnd } from "../chat/run-lease.ts";
import type { OpenPlugins } from "../connectors/known-people.ts";
import { PluginService } from "../connectors/plugin.service.ts";
import { Buckets } from "../gate/buckets.ts";
import { JobService } from "../jobs/job.service.ts";
import { lastTextOf } from "../jobs/reports.ts";
import { MemoryService } from "../memory/memory.service.ts";
import { isSummaryTask } from "../memory/memory-jobs.service.ts";
import type { MemoryItem } from "../memory/memory.types.ts";
import { type WhatWasRead, whatWasRead } from "../memory/outside-words.ts";
import { watch } from "../pulse/pulse.ts";
import { uuidOf } from "../uuid-of.ts";
import { answersTo, describeCards, nameOf } from "./call-cards.ts";
import { EARLIER_MESSAGES, toCallContext, toChatNote } from "./call-context.ts";
import { type CallKey, CallStore, type Saved } from "./call.store.ts";
import { Conversation, type EndReason, type Phone, type Thought } from "./conversation.ts";
import { isWordsOfUser, transcriptOf } from "./transcript.ts";
import { canSpeak, openEars, openMouth } from "./sarvam.ts";
import type { Voice } from "./voices.ts";

const TICK_MS = 3_000;
/** The user has just tapped, and waits to hear that it is done. */
const LOOK_AT_CARDS_EVERY_MS = 700;
const LOOK_FOR_ABANDONED_EVERY_MS = 10_000;
/** A tunnel, or a lift. The line stays open for the user until then. */
const COMES_BACK_WITHIN_MS = 20_000;
const LONGEST_CALL_S = 60 * 60;
const LAST_WARNING_S = 60;
/** To save the end of a call. Until the app hears that it is over, the microphone stays on. */
const TELLS_WITHIN_MS = 3_000;
const LONGEST_NEWS = 2_500;
const CHAT_TRIES = 40;
const CHAT_AGAIN_MS = 500;
/** The user is waiting, so a model that does not answer counts as gone sooner than in the chat. */
const LIMITS = { attempts: 3, retryDelayMs: 300, modelSilenceMs: 5_000 };
/** What is still on its way into the chat when the server stops. */
const SAVES_WITHIN_MS = 5_000;

/** Sarvam charges for each second of sound, so nobody may send more of it than time goes by. */
const HEARD_BYTES_PER_MS = 32;
const HEARD_AHEAD_MS = 10_000;
const SPOKEN_BYTES_PER_MS = 48;

export type CallEnd = EndReason | "hungUp" | "tooLong" | "elsewhere";
export type Refusal = "over" | "unavailable";

/** The app of the user, once it is on the line. */
export interface Caller extends Phone {
  /** Without `isSaved` the line stays open until `onSaved`, because the chat does not have the call yet. */
  onEnd: (reason: CallEnd, seconds: number, isSaved: boolean) => void;
  onSaved: () => void;
  /** Dolphin has put something into the chat. */
  onChatChange: () => void;
  /** The app has another line by now. */
  onReplaced: () => void;
}

interface LiveCall extends CallKey {
  readonly conversation: Conversation;
  readonly startedAt: Date;
  /** Longer work that is done after this, and reminders that come after it, have not been brought up yet. */
  readonly newsSince: Date;
  /** From before this server had it. */
  readonly secondsBefore: number;
  caller: Caller | null;
  lostAt: number | null;
  heardBytes: number;
  /** How much of Dolphin's sound went to the app, or would have while it was away. */
  sentBytes: number;
  /** What the app had not played yet when it lost its line. */
  unplayedMs: number;
  isBusy: boolean;
  isWarned: boolean;
  /** How many jobs this call has started, for `JobService.deskFor`. */
  jobs: number;
  /** Messages in the chat that came from this call or that it has brought up, and reminders that it has. */
  known: Set<string>;
  /** Since when the user can type in the chat while they talk. */
  readonly calledAt: Date;
  timer: NodeJS.Timeout | undefined;
  /** The database can be slow, and then one look must not wait behind the other. */
  isTicking: boolean;
  isLookingAtCards: boolean;
  /** Something that this call has asked for is not decided or done yet. */
  hasCards: boolean;
  /** How often something was asked for, to notice that it happened while we looked. */
  cardsPut: number;
  cardTimer: NodeJS.Timeout | undefined;
  /** An app that Dolphin has looked into. See `CallProgress`. */
  sourceConnectionId: string | null;
  release: () => void;
  /** Once it is, it only goes away when the user deletes it. */
  isInChat: boolean;
  /** The user has deleted everything. */
  isDeleted: boolean;
}

/** Holds the calls that go on here, and writes them into the chat. */
@Injectable()
export class CallService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(CallService.name);
  /** One for each user. */
  private readonly calls = new Map<string, LiveCall>();
  /** The newest connection of each user that is still being put through. */
  private readonly connecting = new Map<string, Promise<Refusal | null>>();
  /** Calls that are over for the user, and wait for their place in the chat. */
  private readonly ending = new Map<LiveCall, Promise<void>>();
  private readonly summaries = new Set<Promise<void>>();
  /** Each new call opens two lines to Sarvam, which allows only so many for all users together. */
  private readonly newCalls = new Buckets(6, 0.1);
  private readonly shutdown = new AbortController();
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(CallStore) private readonly store: CallStore,
    @Inject(ChatStore) private readonly chat: ChatStore,
    @Inject(JobService) private readonly jobs: JobService,
    @Inject(MemoryService) private readonly memory: MemoryService,
    @Inject(ChatService) private readonly replies: ChatService,
    @Inject(PluginService) private readonly plugins: PluginService,
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(ApprovalStore) private readonly cards: ApprovalStore,
  ) {}

  onApplicationBootstrap(): void {
    watch("calls", () => this.calls.size);
    this.memory.beforeDeletion((userId) => this.drop(userId));
    void this.recover();
    this.timer = setInterval(() => {
      this.newCalls.tidy();
      void this.recover();
    }, LOOK_FOR_ABANDONED_EVERY_MS);
    this.timer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await Promise.all(
      [...this.calls.values()].map(async (call) => {
        this.forget(call);
        await this.save(call).catch((error: unknown) => this.warn(call, error));
        await this.store.release(call);
      }),
    );
    // A call that is over waits for the reply that is being written, and nobody else knows of it.
    await Promise.race([Promise.all(this.ending.values()), delay(SAVES_WITHIN_MS, undefined, { ref: false })]);
    this.shutdown.abort();
    await Promise.all(this.summaries);
  }

  /**
   * Puts the app through to its call, which can be one that it lost. Null when it can talk. `receivedBytes` is how much
   * of Dolphin's sound the app has got on this call, or null when it does not say so.
   */
  async connect(userId: string, id: string, voice: Voice, caller: Caller, receivedBytes: number | null = null): Promise<Refusal | null> {
    // One after the other: an app that lost its connection can be back before the first one is through.
    const before = this.connecting.get(userId)?.catch(() => {});
    const connecting = Promise.resolve(before).then(() => this.putThrough(userId, id, voice, caller, receivedBytes));
    this.connecting.set(userId, connecting);
    try {
      return await connecting;
    } finally {
      if (this.connecting.get(userId) === connecting) this.connecting.delete(userId);
    }
  }

  private async putThrough(userId: string, id: string, voice: Voice, caller: Caller, receivedBytes: number | null): Promise<Refusal | null> {
    const current = this.calls.get(userId);
    if (current?.id === id) {
      const old = current.caller;
      if (old) {
        // It may not have noticed yet that it is gone.
        this.lose(userId, old);
        old.onReplaced();
      }
      current.caller = caller;
      current.lostAt = null;
      const missingBytes = receivedBytes === null ? null : current.sentBytes - receivedBytes;
      current.conversation.back(missingBytes === null ? current.unplayedMs : missingBytes / SPOKEN_BYTES_PER_MS);
      return null;
    }
    if (current) await this.end(current, "elsewhere");
    if (!canSpeak()) {
      this.logger.error("Set SARVAM_API_KEY in server/.env to let users call.");
      return "unavailable";
    }

    const key = { userId, id, runId: randomUUID() };
    const row = await this.store.takeOver(key);
    if (!row) {
      if (await this.store.exists(userId, id)) return "over";
      if (this.newCalls.take(userId) > 0) return "unavailable";
    }
    const call = this.open(key, caller, { row, voice });
    this.calls.set(userId, call);
    // What the app still plays is from before this server had the call.
    if (row) caller.drop();
    call.conversation.start();
    this.logger.log(`Call ${id} ${row ? "goes on" : "starts"}`);
    return null;
  }

  hear(userId: string, caller: Caller, sound: Buffer): void {
    const call = this.callOf(userId, caller);
    if (!call) return;
    const most = (Date.now() - call.startedAt.getTime() + HEARD_AHEAD_MS) * HEARD_BYTES_PER_MS;
    if (call.heardBytes + sound.length > most) return;
    call.heardBytes += sound.length;
    call.conversation.hear(sound);
  }

  setMuted(userId: string, caller: Caller, isMuted: boolean): void {
    this.callOf(userId, caller)?.conversation.setMuted(isMuted);
  }

  setVoice(userId: string, caller: Caller, voice: Voice): void {
    this.callOf(userId, caller)?.conversation.setVoice(voice);
  }

  cutIn(userId: string, caller: Caller): void {
    this.callOf(userId, caller)?.conversation.interrupt();
  }

  hangUp(userId: string, caller: Caller): void {
    const call = this.callOf(userId, caller);
    if (call) void this.end(call, "hungUp");
  }

  /** Before everything of the user is deleted. Nothing of their call may be written down after that. */
  private async drop(userId: string): Promise<void> {
    await this.connecting.get(userId)?.catch(() => null);
    const call = this.calls.get(userId);
    for (const one of [...(call ? [call] : []), ...this.ending.keys()]) {
      if (one.userId === userId) one.isDeleted = true;
    }
    if (!call) return;
    this.forget(call);
    call.caller?.onEnd("hungUp", this.secondsOf(call), true);
  }

  /** The connection is gone, but the user may be back in a moment. */
  lose(userId: string, caller: Caller): void {
    const call = this.callOf(userId, caller);
    if (!call) return;
    call.caller = null;
    call.lostAt = Date.now();
    call.unplayedMs = call.conversation.away();
  }

  /** Only the newest connection of a call speaks for it. */
  private callOf(userId: string, caller: Caller): LiveCall | null {
    const call = this.calls.get(userId);
    return call?.caller === caller ? call : null;
  }

  private open(key: CallKey, caller: Caller, { row, voice }: { row: MessageRow | null; voice: Voice }): LiveCall {
    let release = () => {};
    // The host sleeps when it sees no traffic, and it does not see that someone is thinking.
    waitUntil(new Promise<void>((resolve) => (release = resolve)));
    const phone: Phone = {
      show: (state) => call.caller?.show(state),
      play: (sound) => {
        call.sentBytes += sound.length;
        call.caller?.play(sound);
      },
      hold: () => call.caller?.hold(),
      goOn: () => call.caller?.goOn(),
      drop: () => call.caller?.drop(),
      caption: (who, text) => call.caller?.caption(who, text),
    };
    const conversation = new Conversation(
      {
        phone,
        openEars,
        openMouth,
        hearsEverybody: process.env.NEAR_VOICE?.trim() === "off",
        think: (said, style, signal) => this.think(call, said, style, signal),
        isBusy: () => call.isBusy || call.hasCards,
        onChange: () => void this.save(call).catch((error: unknown) => this.warn(call, error)),
        onOver: (reason) => void this.end(call, reason),
        warn: (problem) => this.warn(call, problem),
      },
      voice,
      row ? progressOf(row).steps : [],
    );
    const call: LiveCall = {
      ...key,
      conversation,
      caller,
      secondsBefore: row?.callSeconds ?? 0,
      startedAt: new Date(),
      // Nobody was there to bring it up while the call had no server.
      newsSince: new Date(Date.now() - (row ? COMES_BACK_WITHIN_MS + TICK_MS : 0)),
      lostAt: null,
      heardBytes: 0,
      sentBytes: 0,
      unplayedMs: 0,
      // There may be something from before the call. The first look tells.
      isBusy: true,
      isWarned: false,
      jobs: row ? countJobs(conversation.said) : 0,
      known: new Set(),
      calledAt: row?.createdAt ?? new Date(),
      timer: setInterval(() => void this.tick(call), TICK_MS),
      isTicking: false,
      isLookingAtCards: false,
      // One that a lost server put there may still wait.
      hasCards: row !== null,
      cardsPut: 0,
      cardTimer: setInterval(() => void this.bringAnswers(call), LOOK_AT_CARDS_EVERY_MS),
      sourceConnectionId: row?.sourceConnectionId ?? null,
      release,
      isInChat: row !== null,
      isDeleted: false,
    };
    return call;
  }

  private async *think(call: LiveCall, said: ModelMessage[], style: SpeakingStyle, signal: AbortSignal): AsyncGenerator<Thought> {
    const { userId } = call;
    let progress: ReplyProgress = { steps: [], text: "" };
    // All of it anew each time, because something may have been saved or forgotten since. A call goes on without it.
    const [before, typed, memory, connected, cards] = await Promise.all([
      this.store.chatBefore(userId, call.calledAt, EARLIER_MESSAGES).catch(() => ({ summary: null, rows: [] })),
      this.store.chatSince(userId, call.id, call.calledAt).catch(() => []),
      // It leaves out when it was said, which is now.
      this.memory.prepareReplyContext(userId, {
        currentUserMessageId: call.id,
        replyId: call.id,
        previousUserMessage: said.filter(isWordsOfUser).map(({ content }) => String(content)).at(-2),
        whatWasRead: (): WhatWasRead => whatWasRead([...before.rows, ...typed], [...said, ...progress.steps]),
      }),
      this.plugins.connectedTo(userId).catch(() => ({})),
      this.cardsOf(call).catch(() => []),
    ]);
    const note = toChatNote(typed, call.known);
    const context = toCallContext(before.summary, before.rows.filter(({ id }) => id !== call.id));
    const history = [...context, ...(note ? [note] : []), ...said];
    const plugins = this.plugins.open(connected, {
      requestId: call.id,
      timeZone: memory.timeZone,
      userMessages: [
        ...[...before.rows, ...typed].filter(({ role }) => role === "user").map(({ text }) => text),
        ...said.filter(isWordsOfUser).map(({ content }) => String(content)),
      ],
      approvedRecipients: [...before.rows, ...typed]
        .flatMap(approvalsOf)
        .flatMap(({ status, recipients }) => (status === "approved" ? recipients : [])),
      signal,
      onUse: async (connectionId) => {
        call.sourceConnectionId = connectionId;
      },
    });

    // Whoever cuts in may be saying no. Whoever hangs up still wants what they have asked for.
    let isWithdrawn = false;
    signal.addEventListener("abort", () => (isWithdrawn = this.calls.get(userId) === call), { once: true });

    let jobsBeforeStep = call.jobs;
    // Once around for each time that it wants to do something, and has more to say than that.
    while (true) {
      const events = runAgent({
        role: "caller",
        history,
        progress,
        style,
        userId,
        ...memory,
        ...plugins,
        // It never changes anything here: that would be lost when the user cuts in, or be done twice.
        needsApproval: async ({ tool, input }) => actionOf(tool, input) !== null,
        signal,
        limits: LIMITS,
        desk: () => {
          const desk = this.jobs.deskFor(call, call.jobs);
          return {
            ...desk,
            describe: async () => [await desk.describe(), describeCards(await this.cardsOf(call).catch(() => cards))].filter(Boolean).join(" "),
            start: async (jobs) => {
              // Longer work belongs to a message of the chat, and a call is one only once it is saved.
              await this.putInChat(call);
              await desk.start(jobs);
              // Counted at once: when the user cuts in now, what they ask for next is something new.
              call.jobs += jobs.length;
              call.isBusy = true;
            },
          };
        },
        line: {
          sendToChat: (text) => this.sendToChat(call, text),
          endCall: () => call.conversation.hangUp(),
          dropCard: (id) => this.dropCards(call, id),
          cards: outcomeOf(cards),
        },
      });
      let isAsking = false;
      for await (const event of events) {
        // A step that is tried again finds what it has started already.
        if (event.type === "retrying") call.jobs = jobsBeforeStep;
        if (event.type === "step") jobsBeforeStep = call.jobs;
        if (event.type === "waiting") continue;
        if (event.type !== "step" || openCalls(event.messages).length === 0) {
          progress = advance(progress, event);
          yield event;
          continue;
        }
        if (isWithdrawn) return;
        // Only now, with a result for each call: whoever cuts in would leave one without, and the model cannot read that.
        const put = await this.putOnScreen(call, event.messages, { plugins, timeZone: memory.timeZone, isWithdrawn: () => isWithdrawn });
        const step = { ...event, messages: put.messages };
        progress = advance(progress, step);
        // First, because after a goodbye nothing more is heard than the step.
        if (put.asked) yield put.asked;
        yield step;
        if (put.asked) return;
        isAsking = true;
      }
      if (!isAsking) return;
    }
  }

  /**
   * Puts what Dolphin wants to do in the user's apps on their screen, and gives the step with a result for each call.
   * `asked` when there is nothing else in the step that it has to speak of.
   */
  private async putOnScreen(
    call: LiveCall,
    step: ModelMessage[],
    { plugins, timeZone, isWithdrawn }: { plugins: OpenPlugins; timeZone: string; isWithdrawn: () => boolean },
  ): Promise<{ messages: ModelMessage[]; asked: Extract<Thought, { type: "asked" }> | null }> {
    const calls = openCalls(step);
    let results: ("asked" | "agreed" | ToolOutput)[];
    let replaced: string[] = [];
    let closed: string[] = [];
    try {
      const before = (await this.cardsOf(call)).flatMap(approvalsOf);
      const prepared = await this.approvals.prepare({ userId: call.userId, before }, call.id, calls, plugins, timeZone);
      const { wanted } = prepared;
      results = prepared.results;
      const purposes = new Set(wanted.map(({ approval }) => approval.onCall?.purpose));
      replaced = before.filter((one) => isOnHold(one) && purposes.has(one.onCall?.purpose)).map(nameOf);
      if (wanted.length > 0) closed = (await this.putForward(call, wanted, isWithdrawn)).map(nameOf);
    } catch (error) {
      this.warn(call, error);
      results = calls.map(() => ({ type: "error-text", value: NOT_PUT }));
    }
    const onScreen = { ...ON_SCREEN, ...(replaced.length > 0 && { tookThePlaceOf: replaced }), ...(closed.length > 0 && { tookOffTheirScreen: closed }) };
    const outputs = calls.map((one, index) => {
      const result = results[index] ?? "asked";
      const output: ToolOutput = typeof result === "string" ? { type: "json", value: result === "agreed" ? UNDER_WAY : onScreen } : result;
      return { call: one, output };
    });
    const messages = withOutputs(step, outputs);
    // What went wrong, what it has looked up in the same step, and what is off the screen now is still to be said.
    const hasMore =
      closed.length > 0 ||
      results.some((result) => typeof result !== "string") ||
      messages.some(
        ({ role, content }) =>
          role === "tool" &&
          content.some((part) => part.type === "tool-result" && !isHidden(part.toolName) && !calls.some(({ callId }) => callId === part.toolCallId)),
      );
    return { messages, asked: hasMore ? null : { type: "asked", isAgreed: results.every((result) => result === "agreed") } };
  }

  /** Gives what the chat had asked, and what is off the screen now. */
  private async putForward(call: LiveCall, wanted: Wanted[], isWithdrawn: () => boolean): Promise<Approval[]> {
    // As with longer work, so that the chat has the call before what came of it.
    await this.putInChat(call);
    const mayAdd = () => !call.isDeleted && !isWithdrawn();
    for (let attempt = 1; attempt <= CHAT_TRIES && mayAdd(); attempt += 1) {
      const put = await this.replies.putForward(call.userId, wanted, mayAdd);
      if (put) {
        call.cardsPut += 1;
        call.hasCards = true;
        call.caller?.onChatChange();
        return put.closed;
      }
      await delay(CHAT_AGAIN_MS);
    }
    throw new Error("Nothing was put on the screen: the chat is busy, or the user went on with something else");
  }

  private cardsOf(call: LiveCall) {
    return this.cards.ofCall(call.userId, call.id, call.calledAt);
  }

  /** The user said on the line that they do not want it, which is the same as a tap on Decline. */
  private async dropCards(call: LiveCall, id?: string): Promise<string[]> {
    const dropped: string[] = [];
    for (const reply of await this.cardsOf(call)) {
      for (const approval of approvalsOf(reply)) {
        if (!isPending(approval) || (id && approval.id !== id)) continue;
        const after = await this.replies.decide(call.userId, reply.id, approval.id, "decline");
        const now = after.role === "assistant" && after.approvals?.find((one) => one.id === approval.id);
        // A tap on Approve can have come first.
        if (!now || now.status !== "declined") continue;
        // They have just said it, so it is not brought up again.
        call.known.add(approval.id);
        dropped.push(`[${approval.id}] ${nameOf(approval)}`);
      }
    }
    if (dropped.length > 0) call.caller?.onChatChange();
    return dropped;
  }

  private async sendToChat(call: LiveCall, text: string): Promise<void> {
    // The same message has the same id, so a step that is tried again does not send it twice.
    const id = uuidOf(`${call.id} ${text}`);
    for (let attempt = 1; attempt <= CHAT_TRIES; attempt += 1) {
      if (await this.store.addMessage(call.userId, id, text, () => !call.isDeleted)) {
        call.known.add(id);
        call.caller?.onChatChange();
        return;
      }
      await delay(CHAT_AGAIN_MS);
    }
    throw new Error("The chat is busy, so nothing was sent. Tell the user, and try again when they ask.");
  }

  private async putInChat(call: LiveCall): Promise<void> {
    for (let attempt = 1; attempt <= CHAT_TRIES; attempt += 1) {
      if ((await this.save(call)) !== "waiting") return;
      await delay(CHAT_AGAIN_MS);
    }
    throw new Error("The chat is busy, so nothing was started. Tell the user, and try again when they ask.");
  }

  private secondsOf(call: LiveCall): number {
    const until = call.lostAt ?? Date.now();
    return call.secondsBefore + Math.max(0, until - call.startedAt.getTime()) / 1000;
  }

  /** Everything that has to be looked at now and then while a call goes on. */
  private async tick(call: LiveCall): Promise<void> {
    if (this.calls.get(call.userId) !== call) return;
    if (call.lostAt !== null && Date.now() - call.lostAt > COMES_BACK_WITHIN_MS) {
      return this.end(call, "hungUp");
    }
    const left = LONGEST_CALL_S - this.secondsOf(call);
    if (left <= 0) return this.end(call, "tooLong");
    if (left <= LAST_WARNING_S && !call.isWarned) {
      call.isWarned = true;
      call.conversation.tell({ line: "almostOver" });
    }
    if (call.isTicking) return;
    call.isTicking = true;
    try {
      if ((await this.save(call)) === "lost") {
        this.logger.warn(`Call ${call.id} goes on elsewhere`);
        this.forget(call);
        call.caller?.onEnd("elsewhere", this.secondsOf(call), true);
        return;
      }
      await this.bringNews(call);
      await this.bringReminders(call);
    } catch (error) {
      this.warn(call, error);
    } finally {
      call.isTicking = false;
    }
  }

  /** Tells the user on the line that their longer work is done. */
  private async bringNews(call: LiveCall): Promise<void> {
    if (!call.isBusy) return;
    // In this order: one that is delivered in between is then found the next time.
    const open = await this.jobs.list(call.userId);
    for (const job of await this.jobs.deliveredSince(call.userId, call.newsSince)) {
      if (call.known.has(job.id)) continue;
      call.known.add(job.id);
      const about = `[What you were working on, "${job.title}", is done,`;
      const row = await this.chat.find(call.userId, job.id);
      const isKnown = call.conversation.said.some(({ content }) => typeof content === "string" && content.startsWith(about));
      if (!row || isKnown) continue;
      call.caller?.onChatChange();
      const result = lastTextOf(progressOf(row)).slice(0, LONGEST_NEWS) || "It could not be finished.";
      call.conversation.tell({
        event: `${about} and the whole result is in the user's chat now. This is it:\n${result}\n\nBring it up in one or two sentences: the one thing that matters most to them, and that the rest is in the chat.]`,
      });
    }
    call.isBusy = open.length > 0;
  }

  /** Tells the user what came of the things that they have approved or declined on their screen. */
  private async bringAnswers(call: LiveCall): Promise<void> {
    if (!call.hasCards || call.isLookingAtCards || this.calls.get(call.userId) !== call) return;
    const { cardsPut } = call;
    call.isLookingAtCards = true;
    try {
      let isOpen = false;
      for (const reply of await this.cardsOf(call)) {
        const approvals = approvalsOf(reply);
        if (reply.status === "working" || (reply.status === "waiting" && approvals.some(isPending))) {
          isOpen = true;
          continue;
        }
        // In one go: the user has answered them one after the other, and nothing is done before the last.
        // What they said no to on the line is in what `dropCard` gave, with its id, also when another server had this call then.
        const said = JSON.stringify(call.conversation.said);
        const news = approvals.filter(({ id }) => !call.known.has(id) && !said.includes(`[${id}]`));
        if (news.length === 0) continue;
        for (const { id } of news) call.known.add(id);
        call.caller?.onChatChange();
        const event = answersTo(news);
        // The server that had this call before may have said it already.
        const isKnown = reply.updatedAt < call.newsSince || call.conversation.said.some(({ content }) => content === event);
        if (event && !isKnown) call.conversation.tell({ event });
      }
      if (call.cardsPut === cardsPut) call.hasCards = isOpen;
    } catch (error) {
      this.warn(call, error);
    } finally {
      call.isLookingAtCards = false;
    }
  }

  /** Says a reminder aloud that has just come into the chat, because the user is on the line and may not see it. */
  private async bringReminders(call: LiveCall): Promise<void> {
    for (const item of await this.memory.remindedSince(call.userId, call.newsSince)) {
      const time = `${item.id} ${item.reminder?.lastRunAt}`;
      if (call.known.has(time)) continue;
      call.known.add(time);
      call.caller?.onChatChange();
      call.conversation.tell({ event: describeReminder(item) });
    }
  }

  /** A call in which the user said nothing leaves no trace. */
  private async save(call: LiveCall): Promise<Saved> {
    if (!hasWords(call)) return "saved";
    const { sourceConnectionId } = call;
    const progress = { said: call.conversation.said, seconds: this.secondsOf(call), sourceConnectionId };
    const saved = await this.store.save(call, progress, () => !call.isInChat && !call.isDeleted);
    if (saved === "saved") call.isInChat = true;
    return saved;
  }

  private forget(call: LiveCall): void {
    if (this.calls.get(call.userId) === call) this.calls.delete(call.userId);
    clearInterval(call.timer);
    clearInterval(call.cardTimer);
    call.conversation.close();
    call.release();
  }

  private async end(call: LiveCall, reason: CallEnd): Promise<void> {
    if (this.calls.get(call.userId) !== call) return;
    const seconds = this.secondsOf(call);
    this.forget(call);
    // Only numbers. They tell what goes wrong on real phones, and nobody else could.
    this.logger.log(`Call ${call.id} ends after ${Math.round(seconds)} s: ${reason} ${JSON.stringify(call.conversation.numbers())}`);
    let isSaved = false;
    const saving = this.saveEndOf(call).finally(() => {
      isSaved = true;
      this.ending.delete(call);
    });
    this.ending.set(call, saving);
    await Promise.race([saving, delay(TELLS_WITHIN_MS, undefined, { ref: false })]);
    call.caller?.onEnd(reason, seconds, isSaved);
    if (!isSaved) void saving.then(() => call.caller?.onSaved());
    // They may have put the phone away, and nothing is done before they answer. Who still looks at it is not told.
    if (call.hasCards) void this.remindOfCards(call).catch((error: unknown) => this.warn(call, error));
  }

  private async remindOfCards(call: LiveCall): Promise<void> {
    this.approvals.notify(call.userId, (await this.cardsOf(call)).flatMap(approvalsOf));
  }

  private async saveEndOf(call: LiveCall): Promise<void> {
    let row: MessageRow | null = null;
    await saveEnd(
      async () => {
        await this.putInChat(call);
        row = await this.store.hangUp(call);
      },
      () => this.shutdown.signal.aborted,
      (error) => this.warn(call, error),
    );
    if (row) this.summarize(row);
  }

  private summarize(row: MessageRow): void {
    const work = this.writeSummary(row)
      .catch((error: unknown) => this.logger.warn(`Could not summarize call ${row.id}: ${String(error)}`))
      .finally(() => this.summaries.delete(work));
    this.summaries.add(work);
    waitUntil(work);
  }

  private async writeSummary(row: MessageRow): Promise<void> {
    let progress: ReplyProgress = { steps: [], text: "" };
    const events = runAgent({
      role: "callSummarizer",
      history: [{ role: "user", content: `The call:\n${transcriptOf(progressOf(row).steps)}` }],
      userId: row.userId,
      signal: this.shutdown.signal,
    });
    for await (const event of events) {
      progress = advance(progress, event);
      // In both cases it is tried again once the lease is over.
      if (event.type === "cancelled") return;
      if (event.type === "failed") throw new Error(event.failure.message);
    }
    const isSaved = await this.store.saveSummary(row.id, lastTextOf(progress).trim());
    if (isSaved) this.memory.onReplyFinished(row.userId, row.id);
  }

  private async recover(): Promise<void> {
    try {
      for (const row of await this.store.claimAbandoned()) {
        this.logger.warn(`Call ${row.id} was left behind, and ends now`);
        this.summarize(row);
      }
    } catch (error) {
      this.logger.warn(`Could not look for calls that were left behind: ${String(error)}`);
    }
  }

  private warn(call: LiveCall, problem: unknown): void {
    this.logger.warn(`Call ${call.id}: ${String(problem)}`);
  }
}

/** What the model is told of a call that waits for the user. The words that they hear are ours (`asked`). */
const ON_SCREEN = {
  status: WAITING_FOR_APPROVAL,
  note: "It is on their screen, and not done. It is done when they tap Approve, and a note in brackets tells you so.",
};
const UNDER_WAY = { status: "under_way", note: "It is being done right now. A note in brackets tells you how it went." };
const NOT_PUT = "The chat is busy, so nothing was put on their screen and nothing was done. Tell them, and try again when they ask.";

function outcomeOf(cards: { approvals: unknown }[]): { isWaiting: boolean; isDone: boolean } {
  const approvals = cards.flatMap(approvalsOf);
  return {
    isWaiting: approvals.some((approval) => isPending(approval) || (approval.status === "approved" && approval.output === null)),
    isDone: approvals.some(({ output }) => output !== null && !output.type.startsWith("error")),
  };
}

function hasWords({ conversation }: LiveCall): boolean {
  return transcriptOf(conversation.said).includes("User: ");
}

function describeReminder({ content, reminder }: MemoryItem): string {
  if (reminder?.kind !== "task") {
    return `[Something that they wanted to be reminded of is due now: "${content}". It is in their chat too. Tell them in one short sentence, and nothing else.]`;
  }
  return isSummaryTask({ kind: "task", content })
    ? "[The summary that they wanted is in their chat now. Tell them so in one short sentence, and nothing else.]"
    : `[It is time for something that they want you to do: "${content}". It is in their chat too. Ask them in one short sentence whether to do it now, and do it when they say yes.]`;
}

function countJobs(messages: ModelMessage[]): number {
  return messages.reduce((count, { role, content }) => {
    if (role !== "assistant" || typeof content === "string") return count;
    return (
      count +
      content.reduce((sum, part) => {
        if (part.type !== "tool-call" || part.toolName !== "startWork") return sum;
        const { jobs } = part.input as { jobs?: unknown[] };
        return sum + (jobs?.length ?? 0);
      }, 0)
    );
  }, 0);
}
