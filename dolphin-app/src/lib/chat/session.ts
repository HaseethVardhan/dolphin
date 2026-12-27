import type { ChatApi } from '@/lib/chat/api';
import {
  applyChange,
  type Change,
  confirmChange,
  latestReplyOf,
  mergePage,
  type Unsent,
  updateReply,
} from '@/lib/chat/changes';
import { adviceFor, ChatError, SIGNED_OUT, toChatError } from '@/lib/chat/errors';
import { followReply, wait } from '@/lib/chat/follow';
import type {
  AssistantMessage,
  Attachment,
  ChatMessage,
  ChatPage,
  Decision,
  ReportReason,
  UserMessage,
  Work,
  WorkNews,
} from '@/lib/chat/types';
import type { Message } from '@/lib/message';

export interface ChatState {
  /** The chat has loaded once. */
  isReady: boolean;
  loadError: Message | null;
  messages: ChatMessage[];
  /** Where the next older page starts, or null when the start of the chat is loaded. */
  nextBefore: number | null;
  older: 'idle' | 'loading' | 'failed';
  /** Longer work that goes on while the user chats, oldest first. */
  work: Work[];
  /** The reply is still being written, but we cannot hear the server. */
  isConnectionLost: boolean;
  /** Something the user asked for did not work. */
  notice: Message | null;
}

interface Following {
  replyId: string;
  /** Shows the text that came in since the last update, then stops listening. */
  stop: () => void;
}

/** Where messages that the server may not have wait while the app is closed. */
export interface Keeper {
  read: () => Unsent[];
  keep: (unsent: Unsent) => void;
  forget: (messageId: string) => void;
}

const LOAD_FAILED = 'Your chat could not be loaded';
const CHANGE_FAILED: Record<'pause' | 'resume' | 'decide' | 'replace', string> = {
  pause: 'The reply could not be paused',
  resume: 'The reply could not go on',
  decide: 'Your answer did not get through',
  replace: 'Dolphin could not try again',
};
const STOP_FAILED = 'Dolphin could not be stopped';
const TRIES = 4;
const FIRST_WAIT_MS = 500;
/** Longer than our server takes to start again, so nobody has to repeat what they did meanwhile. */
const INSIST_FOR_MS = 30_000;
/** By then it is no longer only slow. */
const LOST_AFTER_MS = 8_000;
/** After that it may no longer be what the user wants, and they decide. */
const STANDS_FOR_MS = 10 * 60_000;
const OPEN_AGAIN_MS = 5_000;
const LONGEST_WAIT_MS = 5 * 60_000;
/** The answer to longer work can come at any moment, but nobody waits for it by the second. */
const ASK_FOR_WORK_EVERY_MS = 3_000;
/** A reminder comes without anything to announce it, and may be a little late anyway. */
const ASK_FOR_NEWS_EVERY_MS = 15_000;
/** A call can go on for long, and only its length is to be seen here. */
const ASK_FOR_CALL_EVERY_MS = 10_000;
/** Nobody looks. The title of the tab still says when an answer has come. */
const ASK_WHILE_HIDDEN_EVERY_MS = 60_000;
/** A page that stays open for weeks would only grow. */
const MOST_MESSAGES = 300;
/** Text goes to the screen in small groups, because each one is work. There it flows out evenly. */
const SHOW_TEXT_EVERY_MS = 100;

/**
 * The user's one chat, as the app sees it: what the server last told us, with the changes it has not
 * confirmed on top. A change that fails is taken away again, and what the server said shows through.
 */
export class ChatSession {
  private state: ChatState = {
    isReady: false,
    loadError: null,
    messages: [],
    nextBefore: null,
    older: 'idle',
    work: [],
    isConnectionLost: false,
    notice: null,
  };
  private confirmed: ChatMessage[] = [];
  private changes: Change[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly api: ChatApi;
  private readonly createId: () => string;
  private following: Following | null = null;
  private workWatch: AbortController | null = null;
  /** What goes on once the message that came by itself is on the screen. */
  private nextWork: Work[] | null = null;
  /** Requests go out one at a time, in the order the user made them. */
  private queue: Promise<void> = Promise.resolve();
  private isLoadQueued = false;
  private isOpeningLater = false;
  /** How often the chat could not be loaded in a row. */
  private failures = 0;
  /** The news that the chat was loaded for last. */
  private openedFor: string | null = null;
  private isHidden = false;
  private isReadingBack = false;
  private life = new AbortController();
  /** What the user did and the server is asked for now. It outlives `life`: a message goes out while the app closes. */
  private asking: AbortController | null = null;
  private readonly keeper: Keeper | null;
  private whenOpened: (() => void)[] = [];

  constructor(api: ChatApi, createId: () => string, keeper: Keeper | null = null) {
    this.api = api;
    this.createId = createId;
    this.keeper = keeper;
    this.changes = (keeper?.read() ?? []).map(({ message, reply, isAgain }) => ({
      type: 'unsent',
      message: { ...message, delivery: message.delivery === 'sending' ? 'failed' : message.delivery },
      reply,
      isAgain,
    }));
  }

  getState = (): ChatState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Loads the chat, or catches up with it. Call it again whenever the app comes back. */
  open = (): void => {
    if (this.life.signal.aborted) {
      this.life = new AbortController();
      // The connection from before may be gone without a word. It is safe to ask again.
      this.asking?.abort();
      for (const goOn of this.whenOpened.splice(0)) goOn();
    }
    if (!this.state.isReady) this.set({ loadError: null });
    this.load();
  };

  private load(): void {
    // One that has not begun yet will bring what is new too.
    if (this.isLoadQueued) return;
    this.isLoadQueued = true;

    this.enqueue(async (signal) => {
      this.isLoadQueued = false;
      try {
        const page = await tryAgain((end) => this.api.loadPage(null, end), signal);
        // The page and the stream were read at different moments, so the stream starts over.
        this.unfollow();
        this.showPage(page);
        this.failures = 0;
        this.sendWhatWaits();
      } catch (error) {
        if (signal.aborted) return;
        if (!this.state.isReady) this.set({ loadError: describe(error, LOAD_FAILED) });
        this.openLater();
      }
      this.followLatest();
    });
  }

  /** Stops listening. The server goes on with the reply. */
  close = (): void => {
    this.life.abort();
    this.workWatch?.abort();
    this.unfollow();
  };

  loadOlder = async (): Promise<void> => {
    const { nextBefore, older } = this.state;
    if (nextBefore === null || older === 'loading') return;
    const { signal } = this.life;
    this.set({ older: 'loading' });
    try {
      const page = await tryAgain((end) => this.api.loadPage(nextBefore, end), signal);
      // The chat may have been loaded afresh in between, and then starts somewhere else.
      if (this.state.nextBefore !== nextBefore) return this.set({ older: 'idle' });
      this.confirmed = [...page.messages, ...this.confirmed];
      this.set({ older: 'idle', nextBefore: page.nextBefore });
    } catch {
      this.set({ older: signal.aborted ? 'idle' : 'failed' });
    }
  };

  /** Whether the page is in a tab that nobody sees. */
  setHidden = (isHidden: boolean): void => {
    this.isHidden = isHidden;
  };

  /** Whether the user reads further up, where nothing may be taken away. */
  setReadingBack = (isReadingBack: boolean): void => {
    this.isReadingBack = isReadingBack;
  };

  /** The files have to be on the server by now. */
  send = (text: string, attachments: Attachment[] = []): void => {
    const [id, replyId] = [this.createId(), this.createId()];
    const createdAt = new Date().toISOString();
    this.deliver({
      message: {
        id,
        role: 'user',
        text,
        createdAt,
        delivery: 'sending',
        ...(attachments.length > 0 && { attachments }),
      },
      reply: emptyReply(replyId, createdAt),
      isAgain: false,
    });
  };

  /** Sends a message that did not reach the server. It keeps its id, so it cannot arrive twice. */
  sendAgain = (id: string): void => {
    const unsent = this.takeOut(id);
    if (unsent) this.deliver({ ...unsent, message: asSending(unsent.message), isAgain: false });
  };

  /** Takes a message that did not reach the server out of the chat, and gives it back to be changed. */
  takeBack = (id: string): UserMessage | null => {
    const unsent = this.takeOut(id);
    if (!unsent) return null;
    this.keeper?.forget(id);
    this.set({});
    return unsent.message;
  };

  pause = (): void => {
    const replyId = latestReplyOf(this.state.messages)?.id;
    if (replyId) {
      this.change({ type: 'pause', replyId }, async (end) => [
        await this.api.act(replyId, 'pause', end),
      ]);
    }
  };

  resume = (): void => {
    const replyId = latestReplyOf(this.state.messages)?.id;
    if (replyId) {
      this.change({ type: 'resume', replyId }, async (end) => [
        await this.api.act(replyId, 'resume', end),
      ]);
    }
  };

  /** Answers something that Dolphin has asked before it does it. */
  decide = (replyId: string, approvalId: string, decision: Decision): void => {
    this.change({ type: 'decide', replyId, approvalId, decision }, async (end) => [
      await this.api.decide(replyId, approvalId, decision, end),
    ]);
  };

  /** Goes on with a failed reply, and writes another in place of one that is done. */
  retry = (): void => {
    const latest = latestReplyOf(this.state.messages);
    if (!latest) return;
    if (latest.status === 'failed') return this.resume();

    const reply = emptyReply(this.createId(), new Date().toISOString());
    this.change({ type: 'replace', replyId: latest.id, reply }, async (end) => [
      await this.api.replace(latest.id, reply.id, end),
    ]);
  };

  /** Tells us that a reply was wrong or harmful. */
  report = (replyId: string, reason: ReportReason): Promise<void> =>
    tryAgain((end) => this.api.report(replyId, reason, end), this.life.signal);

  stopWork = async (): Promise<void> => {
    this.workWatch?.abort();
    this.set({ work: [], notice: null });
    try {
      await tryAgain(this.api.stopWork, this.life.signal);
    } catch (error) {
      this.set({ notice: describe(error, STOP_FAILED) });
    }
    void this.watchWork();
  };

  private deliver(unsent: Unsent): void {
    const { id, text, attachments = [] } = unsent.message;
    const attachmentIds = attachments.map((file) => file.id);
    this.keep(unsent);
    this.change({ ...unsent, type: 'send' }, (end) =>
      this.api.send({ id, replyId: unsent.reply.id, text, attachmentIds }, end),
    );
  }

  private takeOut(id: string): Unsent | null {
    const unsent = this.changes.find((change) => change.type === 'unsent' && change.message.id === id);
    if (unsent?.type !== 'unsent') return null;
    this.changes = this.changes.filter((change) => change !== unsent);
    return unsent;
  }

  /** What got lost on its way goes out by itself once the server is there again, so nobody finds it later. */
  private sendWhatWaits(): void {
    const isFresh = ({ createdAt }: UserMessage) => Date.now() - Date.parse(createdAt) < STANDS_FOR_MS;
    for (const change of [...this.changes]) {
      if (change.type !== 'unsent' || change.isAgain) continue;
      const { message } = change;
      if (message.delivery !== 'failed' || !isFresh(message)) continue;
      const unsent = this.takeOut(message.id);
      if (unsent) this.deliver({ ...unsent, message: asSending(message), isAgain: true });
    }
  }

  /** After signing out nothing may be written any more. */
  private keep(unsent: Unsent): void {
    if (!this.life.signal.aborted) this.keeper?.keep(unsent);
  }

  /** Shows a change at once, asks the server for it, and settles it by the answer. */
  private change(
    change: Exclude<Change, { type: 'unsent' }>,
    request: (signal: AbortSignal) => Promise<ChatMessage[]>,
  ) {
    this.unfollow();
    this.changes = [...this.changes, change];
    this.set({ notice: null });
    const madeAt = Date.now();

    this.enqueue(async () => {
      // What this is about may have gone, when the change before it failed.
      if (change.type !== 'send' && !this.confirmed.some(({ id }) => id === change.replyId)) {
        return this.settle(change);
      }
      try {
        const answer = await this.insist(request, madeAt);
        this.confirmed = confirmChange(this.confirmed, change, answer);
        if (change.type === 'send') this.keeper?.forget(change.message.id);
        this.settle(change);
        // The reply goes on at the end of the chat, and something may have come after it by itself.
        const goesOn = change.type === 'decide' || change.type === 'resume';
        if (goesOn && this.confirmed.at(-1)?.id !== change.replyId) this.load();
      } catch (error) {
        const isSignedOut = toChatError(error).kind === 'signed-out';
        if (change.type === 'send') {
          const unsent = unsentOf(change, error);
          this.keep(unsent);
          this.settle(change, { ...unsent, type: 'unsent' });
          if (isSignedOut) this.set({ notice: SIGNED_OUT });
        } else {
          this.settle(change);
          this.set({ notice: describe(error, CHANGE_FAILED[change.type]) });
        }
        // The server may have done it all the same, and only its answer got lost.
        if (!isSignedOut) this.load();
      }
      this.followLatest();
    });
  }

  /**
   * Asks for something that the user did, until there is an answer or it has taken too long. While the app is closed it
   * waits, and then asks again: the system may have cut the connection, and nobody was there to see that it failed.
   */
  private async insist<T>(request: (signal: AbortSignal) => Promise<T>, madeAt: number): Promise<T> {
    let startedAt = Date.now();
    let pauseMs = FIRST_WAIT_MS;
    while (true) {
      if (Date.now() - madeAt > STANDS_FOR_MS) throw new ChatError('unreachable');
      const { signal } = this.life;
      const asking = new AbortController();
      this.asking = asking;
      const slow = setTimeout(() => this.set({ isConnectionLost: true }), LOST_AFTER_MS);
      try {
        const answer = await request(asking.signal);
        clearTimeout(slow);
        if (this.state.isConnectionLost) this.set({ isConnectionLost: false });
        return answer;
      } catch (error) {
        clearTimeout(slow);
        const chatError = toChatError(error);
        const waitMs = Math.max(pauseMs, chatError.waitMs);
        const isOver = !signal.aborted && Date.now() + waitMs - startedAt > INSIST_FOR_MS;
        if (chatError.kind !== 'unreachable' || isOver) {
          this.set({ isConnectionLost: false });
          throw chatError;
        }
        if (signal.aborted) {
          await this.opened();
          startedAt = Date.now();
          pauseMs = FIRST_WAIT_MS;
        } else {
          this.set({ isConnectionLost: true });
          await wait(waitMs, signal);
          pauseMs *= 2;
        }
      }
    }
  }

  private opened(): Promise<void> {
    if (!this.life.signal.aborted) return Promise.resolve();
    return new Promise((resolve) => this.whenOpened.push(resolve));
  }

  private settle(change: Change, ...replacement: Change[]): void {
    this.changes = this.changes.flatMap((other) => (other === change ? replacement : [other]));
    this.set({});
  }

  private showPage(page: ChatPage): void {
    const { messages, nextBefore } = mergePage(
      { messages: this.confirmed, nextBefore: this.state.nextBefore },
      page,
      this.confirmed.length <= MOST_MESSAGES || this.isReadingBack,
    );
    const known = new Set(messages.map(({ id }) => id));
    this.confirmed = messages;
    this.changes = this.changes.filter((change) => {
      if (change.type !== 'unsent' || !known.has(change.message.id)) return true;
      this.keeper?.forget(change.message.id);
      return false;
    });
    const work = this.nextWork ?? this.state.work;
    this.nextWork = null;
    this.set({ isReady: true, loadError: null, nextBefore, work });
  }

  /** What we show may be out of date until the server answers, so we ask until it does. */
  private openLater(): void {
    if (this.isOpeningLater) return;
    this.isOpeningLater = true;
    const { signal } = this.life;
    const waitMs = Math.min(OPEN_AGAIN_MS * 2 ** this.failures, LONGEST_WAIT_MS);
    this.failures += 1;
    void wait(waitMs, signal).then(() => {
      this.isOpeningLater = false;
      if (!signal.aborted) this.load();
    });
  }

  /** Asks what goes on besides the chat, and whether a message came by itself, for as long as the chat is open. */
  private async watchWork(): Promise<void> {
    this.workWatch?.abort();
    if (this.life.signal.aborted) return;
    const watch = new AbortController();
    this.workWatch = watch;
    let failures = 0;

    while (!watch.signal.aborted) {
      try {
        const news = await this.api.loadWork(watch.signal);
        if (watch.signal.aborted) return;
        failures = 0;
        if (this.isBehind(news)) {
          // The same again means that loading the chat does not help. It must not go round and round.
          const reason = JSON.stringify(news);
          if (reason === this.openedFor) await wait(ASK_FOR_WORK_EVERY_MS, watch.signal);
          if (watch.signal.aborted) return;
          this.openedFor = reason;
          this.nextWork = news.work;
          // Asks again once the message is there.
          return this.load();
        }
        this.openedFor = null;
        const { work } = news;
        // Everything on the screen is drawn again for each change, and mostly there is none.
        const isSame =
          work.length === this.state.work.length &&
          work.every(({ id }, index) => id === this.state.work[index].id);
        if (!isSame) this.set({ work });
        if (this.state.messages.some((message) => message.role === 'user' && message.call?.isLive)) {
          await wait(this.isHidden ? ASK_WHILE_HIDDEN_EVERY_MS : ASK_FOR_CALL_EVERY_MS, watch.signal);
          // Shows it as it is by then, and asks again.
          if (!watch.signal.aborted) this.load();
          return;
        }
      } catch {
        // It never gives up, or reminders would stop coming after one bad moment.
        failures += 1;
      }
      await wait(this.pauseBetweenNews(failures), watch.signal);
    }
  }

  private pauseBetweenNews(failures: number): number {
    if (failures > 0) return Math.min(ASK_FOR_NEWS_EVERY_MS * 2 ** (failures - 1), LONGEST_WAIT_MS);
    if (this.isHidden) return ASK_WHILE_HIDDEN_EVERY_MS;
    const isAsking = this.state.messages.some(
      (message) => message.role === 'assistant' && message.status === 'waiting',
    );
    return this.state.work.length > 0 || isAsking ? ASK_FOR_WORK_EVERY_MS : ASK_FOR_NEWS_EVERY_MS;
  }

  /** Whether the server has something that is not on the screen. */
  private isBehind({ work, latestId, waitingId }: WorkNews): boolean {
    const isHere = (id: string) => this.state.messages.some((message) => message.id === id);
    // An answer has the id of its work, and may have come just before a message of the user.
    const isOver = ({ id }: Work) => !work.some((other) => other.id === id) && !isHere(id);
    // The user may have answered it on another device, or not for so long that it is over.
    const isAnswered = this.state.messages.some(
      (message) => message.role === 'assistant' && message.status === 'waiting' && message.id !== waitingId,
    );
    return (latestId !== null && !isHere(latestId)) || this.state.work.some(isOver) || isAnswered;
  }

  private followLatest(): void {
    const reply = latestReplyOf(this.confirmed);
    // While a change waits for its answer, the stream may still tell of the time before it.
    const isWaiting = this.changes.some(({ type }) => type !== 'unsent');
    if (isWaiting || this.life.signal.aborted) return;
    if (reply?.status !== 'working') return void this.watchWork();
    if (this.following?.replyId !== reply.id) void this.follow(reply.id);
  }

  private async follow(replyId: string): Promise<void> {
    this.unfollow();
    const controller = new AbortController();
    let text = '';
    let timer: ReturnType<typeof setTimeout> | undefined;

    const show = (update: (reply: AssistantMessage) => AssistantMessage) => {
      clearTimeout(timer);
      timer = undefined;
      text = '';
      this.confirmed = updateReply(this.confirmed, replyId, update);
      this.set({});
    };
    const showText = () => {
      const added = text;
      if (added) show((reply) => ({ ...reply, text: reply.text + added }));
    };
    const following: Following = {
      replyId,
      stop: () => {
        showText();
        controller.abort();
      },
    };
    this.following = following;

    try {
      for await (const event of followReply(this.api, replyId, controller.signal)) {
        if (controller.signal.aborted) return;
        const isConnectionLost = event.type === 'connection-lost';
        if (isConnectionLost !== this.state.isConnectionLost) this.set({ isConnectionLost });
        if (event.type === 'reply') {
          show(() => event.reply);
        } else if (event.type === 'text') {
          text += event.text;
          timer ??= setTimeout(showText, SHOW_TEXT_EVERY_MS);
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (toChatError(error).kind === 'signed-out') this.set({ notice: SIGNED_OUT });
      // Or the server does not know this reply. Either way what we show is out of date.
      this.openLater();
    }
    if (this.following === following) this.unfollow();
    // The reply may have started something.
    void this.watchWork();
  }

  private unfollow(): void {
    this.following?.stop();
    this.following = null;
    if (this.state.isConnectionLost) this.set({ isConnectionLost: false });
  }

  private enqueue(work: (signal: AbortSignal) => Promise<void>): void {
    // One mistake must not keep every later request from going out.
    this.queue = this.queue.then(() => work(this.life.signal)).catch(console.error);
  }

  private set(change: Partial<Omit<ChatState, 'messages'>>): void {
    const messages = this.changes.reduce(applyChange, this.confirmed);
    this.state = { ...this.state, ...change, messages };
    for (const listener of this.listeners) listener();
  }
}

function emptyReply(id: string, createdAt: string): AssistantMessage {
  return {
    id,
    role: 'assistant',
    status: 'working',
    steps: [],
    text: '',
    failure: null,
    isRetrying: false,
    createdAt,
  };
}

function asSending({ problem: _problem, ...message }: UserMessage): UserMessage {
  return { ...message, delivery: 'sending' };
}

const REFUSED: Message = {
  title: 'This message could not be sent',
  advice: 'Change it, then try again.',
};

/** What becomes of a message that did not get through, with the reason if the server gave one. */
function unsentOf({ message, reply, isAgain }: Unsent, error: unknown): Unsent {
  const { kind, words } = toChatError(error);
  const change: Partial<UserMessage> =
    kind === 'limited' || kind === 'rejected'
      ? { delivery: 'refused', problem: words ?? REFUSED }
      : { delivery: 'failed' };
  return { message: { ...message, ...change }, reply, isAgain };
}

function describe(error: unknown, title: string): Message {
  const { kind, words } = toChatError(error);
  if (kind === 'signed-out') return SIGNED_OUT;
  if (kind === 'limited' && words) return words;
  return { title, advice: adviceFor(error) };
}

/** For reading, which nobody waits for by the message. A poor connection is given a few chances. */
async function tryAgain<T>(request: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await request(signal);
    } catch (error) {
      const chatError = toChatError(error);
      if (chatError.kind !== 'unreachable' || attempt >= TRIES || signal.aborted) throw chatError;
      await wait(Math.max(chatError.waitMs, FIRST_WAIT_MS * 2 ** (attempt - 1)), signal);
    }
  }
}
