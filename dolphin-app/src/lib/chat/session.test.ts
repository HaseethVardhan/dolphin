/// <reference types="node" />

import assert from 'node:assert/strict';
import { beforeEach, describe, it, type Mock, mock } from 'node:test';

import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';

import type { ChatApi } from '@/lib/chat/api';
import { ChatError, noSessionError } from '@/lib/chat/errors';
import { approvalIn, askingReplyOf, type Unsent } from '@/lib/chat/changes';
import { ChatSession, type Keeper } from '@/lib/chat/session';
import type { Approval, AssistantMessage, ChatMessage, ReplyEvent, UserMessage } from '@/lib/chat/types';

const TEST = { timeout: 5_000 };
const lost = () => Promise.reject(new ChatError('unreachable'));
const rejected = () => Promise.reject(new ChatError('rejected'));

function reply(id: string, change: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    id,
    role: 'assistant',
    status: 'finished',
    steps: [],
    text: '',
    failure: null,
    isRetrying: false,
    createdAt: '2026-12-25T10:00:00.000Z',
    ...change,
  };
}

function question(id: string, text = id): ChatMessage {
  return { id, role: 'user', text, createdAt: '2026-12-25T10:00:00.000Z' };
}

async function* events(...list: ReplyEvent[]): AsyncGenerator<ReplyEvent> {
  yield* list;
}

type MockApi = { [Name in keyof ChatApi]: Mock<ChatApi[Name]> };

/** An empty chat whose server answers every message with "Hello". */
function createApi(change: Partial<MockApi> = {}): MockApi {
  return {
    loadPage: mock.fn<ChatApi['loadPage']>(async () => ({ messages: [], nextBefore: null })),
    send: mock.fn<ChatApi['send']>(async ({ id, replyId, text }) => [
      question(id, text),
      reply(replyId, { status: 'working' }),
    ]),
    act: mock.fn<ChatApi['act']>(async (id, action) =>
      reply(id, { status: action === 'pause' ? 'paused' : 'working' }),
    ),
    decide: mock.fn<ChatApi['decide']>(async (id) => reply(id, { status: 'working' })),
    replace: mock.fn<ChatApi['replace']>(async (_id, newId) => reply(newId, { status: 'working' })),
    read: mock.fn<ChatApi['read']>(async (id) => reply(id, { text: 'Hello' })),
    stream: mock.fn<ChatApi['stream']>((id) =>
      events({ type: 'reply', reply: reply(id, { text: 'Hello' }) }),
    ),
    loadWork: mock.fn<ChatApi['loadWork']>(async () => ({ work: [], latestId: null, waitingId: null })),
    stopWork: mock.fn<ChatApi['stopWork']>(async () => ({ work: [], latestId: null, waitingId: null })),
    ...change,
  };
}

let nextId = 0;

/** What the server was asked, without the signal that ends it. */
const askedOf = (mocked: Mock<(...args: never[]) => unknown>, index = 0) =>
  (mocked.mock.calls[index].arguments as unknown[]).filter((one) => !(one instanceof AbortSignal));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function open(api: ChatApi): ChatSession {
  const session = new ChatSession(api, () => `id-${(nextId += 1)}`);
  session.open();
  return session;
}

function until(session: ChatSession, isMet: (state: ReturnType<typeof session.getState>) => boolean) {
  return new Promise<ReturnType<typeof session.getState>>((resolve) => {
    const check = () => {
      if (!isMet(session.getState())) return;
      unsubscribe();
      resolve(session.getState());
    };
    const unsubscribe = session.subscribe(check);
    queueMicrotask(check);
  });
}

const isReady = (state: { isReady: boolean }) => state.isReady;
const textIs = (text: string) => ({ messages }: { messages: ChatMessage[] }) =>
  messages.some((message) => message.text === text);
const sentAs = (delivery: UserMessage['delivery']) => ({ messages }: { messages: ChatMessage[] }) =>
  messages.some((message) => message.role === 'user' && message.delivery === delivery);
const lastReply = (messages: ChatMessage[]) => messages.at(-1) as AssistantMessage;
const lastIs = (status: string) => ({ messages }: { messages: ChatMessage[] }) =>
  lastReply(messages)?.status === status;

/** A server that is writing a reply, and keeps the stream open until told otherwise. */
function createWritingApi(text: string) {
  const server = { text, isReachable: true, push: (_event: ReplyEvent) => {} };
  const current = () => reply('r', { status: 'working', text: server.text });
  const api = createApi({
    loadPage: mock.fn<ChatApi['loadPage']>(async () => {
      if (!server.isReachable) throw new ChatError('rejected');
      return { messages: [question('q'), current()], nextBefore: null };
    }),
    stream: mock.fn<ChatApi['stream']>(async function* (_id, signal) {
      yield { type: 'reply', reply: current() };
      while (!signal.aborted) {
        const event = await new Promise<ReplyEvent | null>((resolve) => {
          server.push = resolve;
          signal.addEventListener('abort', () => resolve(null));
        });
        if (event) yield event;
      }
    }),
  });
  return { api, server };
}

describe('noSessionError', () => {
  it('says signed out only when the sign-in service has answered', () => {
    for (const status of [0, 503]) {
      assert.equal(noSessionError(new AuthRetryableFetchError('Failed to fetch', status)).kind, 'unreachable');
    }
    assert.equal(noSessionError(new AuthApiError('Already used', 400, 'refresh_token_already_used')).kind, 'signed-out');
    assert.equal(noSessionError(null).kind, 'signed-out');
  });
});

describe('ChatSession', () => {
  beforeEach(() => {
    nextId = 0;
  });

  it('shows a message and its reply at once, then the server’s answer', TEST, async () => {
    const session = open(createApi());
    await until(session, isReady);

    session.send('Hi');
    const [sent, placeholder] = session.getState().messages;
    assert.equal(sent.text, 'Hi');
    assert.equal(lastReply([placeholder]).status, 'working');

    const { messages } = await until(session, lastIs('finished'));
    assert.deepEqual(messages.map(({ text }) => text), ['Hi', 'Hello']);
    assert.equal(messages[0].role === 'user' && messages[0].delivery, undefined);
  });

  it('sends the files of a message, also when it is sent again', TEST, async () => {
    const api = createApi();
    api.send.mock.mockImplementationOnce(rejected);
    const session = open(api);
    await until(session, isReady);

    const file = { id: 'f', name: 'a.pdf', kind: 'pdf' as const, size: 1, width: null, height: null };
    session.send('', [file]);
    const { messages } = await until(session, (state) =>
      state.messages.some((message) => message.role === 'user' && message.delivery === 'refused'),
    );
    const unsent = messages.find((message) => message.role === 'user');
    assert.deepEqual(unsent?.role === 'user' && unsent.attachments, [file]);

    session.sendAgain(messages[0].id);
    await until(session, lastIs('finished'));
    assert.deepEqual(api.send.mock.calls.map(({ arguments: [{ attachmentIds }] }) => attachmentIds), [['f'], ['f']]);
  });

  it('sends again with the same ids when an answer is lost', TEST, async () => {
    const api = createApi();
    api.send.mock.mockImplementationOnce(lost);
    const session = open(api);
    await until(session, isReady);

    session.send('Hi');
    await until(session, lastIs('finished'));

    assert.equal(api.send.mock.callCount(), 2);
    assert.deepEqual(askedOf(api.send), askedOf(api.send, 1));
  });

  it('keeps a message that could not be sent, and sends it when asked', TEST, async () => {
    const api = createApi({ send: mock.fn<ChatApi['send']>(rejected) });
    const session = open(api);
    await until(session, isReady);

    session.send('Hi');
    const { messages } = await until(session, (state) => state.messages.length === 1);
    assert.equal(messages[0].role === 'user' && messages[0].delivery, 'refused');

    api.send.mock.mockImplementation(async (message) => {
      api.loadPage.mock.mockImplementation(async () => ({
        messages: [question(message.id, message.text), reply(message.replyId, { text: 'Hello' })],
        nextBefore: null,
      }));
      return createApi().send(message, new AbortController().signal);
    });
    session.sendAgain(messages[0].id);
    const after = await until(session, lastIs('finished'));
    assert.deepEqual(after.messages.map(({ text }) => text), ['Hi', 'Hello']);
    assert.deepEqual(askedOf(api.send), askedOf(api.send, 1));
  });

  it('reconnects to a reply after the connection drops, without repeating text', TEST, async () => {
    const api = createApi();
    api.stream.mock.mockImplementationOnce(async function* (id) {
      yield { type: 'reply', reply: reply(id, { status: 'working', text: 'Rivers ' }) };
      yield { type: 'text', text: 'begin' };
      throw new Error('socket closed');
    });
    api.stream.mock.mockImplementationOnce((id) =>
      events(
        { type: 'reply', reply: reply(id, { status: 'working', text: 'Rivers begin high' }) },
        { type: 'text', text: ' up.' },
        { type: 'reply', reply: reply(id, { text: 'Rivers begin high up.' }) },
      ), 1);
    const session = open(api);
    await until(session, isReady);
    const seen = new Set<string>();
    session.subscribe(() => seen.add(lastReply(session.getState().messages)?.text ?? ''));

    session.send('Tell me about rivers');
    await until(session, lastIs('finished'));

    assert.deepEqual(
      [...seen].filter(Boolean),
      ['Rivers ', 'Rivers begin', 'Rivers begin high', 'Rivers begin high up.'],
    );
  });

  it('says so while the server cannot be reached, and recovers', TEST, async () => {
    const api = createApi();
    api.stream.mock.mockImplementationOnce(() => { throw new ChatError('unreachable'); });
    api.read.mock.mockImplementationOnce(lost);
    const session = open(api);
    await until(session, isReady);

    session.send('Hi');
    const during = await until(session, ({ isConnectionLost }) => isConnectionLost);
    assert.equal(lastReply(during.messages).status, 'working');

    const after = await until(session, lastIs('finished'));
    assert.equal(after.isConnectionLost, false);
  });

  it('pauses at once, and the last tap wins over slower answers', TEST, async () => {
    let answerPause = (_reply: AssistantMessage) => {};
    const api = createApi({
      stream: mock.fn<ChatApi['stream']>(async function* (id, signal) {
        yield { type: 'reply', reply: reply(id, { status: 'working', text: 'One' }) };
        await new Promise((resolve) => signal.addEventListener('abort', resolve));
      }),
    });
    api.act.mock.mockImplementationOnce(
      () => new Promise((resolve) => { answerPause = resolve; }),
    );
    const session = open(api);
    await until(session, isReady);
    session.send('Count');
    await until(session, ({ messages }) => lastReply(messages)?.text === 'One');

    const statuses: string[] = [];
    session.subscribe(() => statuses.push(lastReply(session.getState().messages).status));
    session.pause();
    assert.equal(lastReply(session.getState().messages).status, 'paused');
    session.resume();
    await new Promise((resolve) => setTimeout(resolve, 10));
    answerPause(reply('id-2', { status: 'paused', text: 'One' }));
    await until(session, () => api.act.mock.callCount() === 2 && api.stream.mock.callCount() === 2);

    const changes = statuses.filter((status, index) => status !== statuses[index - 1]);
    assert.deepEqual(changes, ['paused', 'working']);
    session.close();
  });

  it('shows the real state again when a pause does not get through', TEST, async () => {
    const { api } = createWritingApi('One');
    api.act.mock.mockImplementation(rejected);
    const session = open(api);
    await until(session, textIs('One'));

    session.pause();
    assert.equal(lastReply(session.getState().messages).status, 'paused');

    const state = await until(session, ({ notice, messages }) => !!notice && lastIs('working')({ messages }));
    assert.equal(state.notice?.title, 'The reply could not be paused');
    session.close();
  });

  it('goes on with a failed reply, and replaces a finished one', TEST, async () => {
    const page = (message: AssistantMessage) => async () => ({
      messages: [question('q'), message],
      nextBefore: null,
    });
    const failedApi = createApi({ loadPage: mock.fn(page(reply('r', { status: 'failed', failure: 'busy' }))) });
    const failed = open(failedApi);
    await until(failed, isReady);
    failed.retry();
    await until(failed, lastIs('finished'));
    assert.deepEqual(askedOf(failedApi.act), ['r', 'resume']);

    const finishedApi = createApi({ loadPage: mock.fn(page(reply('r', { text: 'First' }))) });
    const finished = open(finishedApi);
    await until(finished, isReady);
    finished.retry();
    const { messages } = await until(finished, ({ messages }) => lastReply(messages).text === 'Hello');
    assert.equal(finishedApi.replace.mock.callCount(), 1);
    assert.equal(messages.length, 2);
  });

  it('follows a reply that is still being written when the chat opens', TEST, async () => {
    const api = createApi({
      loadPage: mock.fn<ChatApi['loadPage']>(async () => ({
        messages: [question('q'), reply('r', { status: 'working' })],
        nextBefore: null,
      })),
    });

    const { messages } = await until(open(api), lastIs('finished'));

    assert.equal(lastReply(messages).text, 'Hello');
  });

  it('adds older pages in front and keeps them when it catches up', TEST, async () => {
    const api = createApi({
      loadPage: mock.fn<ChatApi['loadPage']>(async (before) =>
        before === null
          ? { messages: [question('c'), question('d')], nextBefore: 3 }
          : { messages: [question('a'), question('b')], nextBefore: null },
      ),
    });
    const session = open(api);
    await until(session, isReady);

    await session.loadOlder();
    api.loadPage.mock.mockImplementationOnce(async () => ({
      messages: [question('d'), question('e')],
      nextBefore: 4,
    }));
    session.open();
    const state = await until(session, ({ messages }) => messages.at(-1)?.id === 'e');

    assert.deepEqual(state.messages.map(({ id }) => id), ['a', 'b', 'c', 'd', 'e']);
    assert.equal(state.nextBefore, null);
  });

  it('says when the chat cannot be loaded, and loads it when asked', TEST, async () => {
    const api = createApi();
    api.loadPage.mock.mockImplementationOnce(async () => { throw new ChatError('signed-out'); });
    const session = open(api);
    const failed = await until(session, ({ loadError }) => loadError !== null);
    assert.equal(failed.loadError?.title, 'Please sign in again');

    session.open();
    await until(session, isReady);
  });

  it('loses no words when the user comes back while a reply is written', TEST, async () => {
    const { api, server } = createWritingApi('one two');
    const session = open(api);
    await until(session, textIs('one two'));

    // The page is older than what the stream has already moved on to.
    api.loadPage.mock.mockImplementationOnce(async () => ({
      messages: [question('q'), reply('r', { status: 'working', text: 'one' })],
      nextBefore: null,
    }));
    server.text = 'one two three';
    session.open();
    await until(session, textIs('one two three'));
    server.push({ type: 'text', text: ' four' });

    await until(session, textIs('one two three four'));
    session.close();
  });

  it('keeps showing a running reply when the next message is not sent', TEST, async () => {
    const { api } = createWritingApi('one');
    api.send.mock.mockImplementation(rejected);
    const session = open(api);
    await until(session, textIs('one'));

    session.send('Hi');
    await until(session, ({ messages }) => {
      const [running, unsent] = messages.slice(-2);
      return unsent.role === 'user' && running.role === 'assistant' && running.status === 'working';
    });
    session.pause();
    await until(session, () => api.act.mock.callCount() === 1);
    assert.deepEqual(askedOf(api.act), ['r', 'pause']);
    session.close();
  });

  it('puts the answer back when another could not be written', TEST, async () => {
    let isReachable = true;
    const api = createApi({
      loadPage: mock.fn<ChatApi['loadPage']>(async () => {
        if (!isReachable) throw new ChatError('rejected');
        return { messages: [question('q'), reply('r', { text: 'Good answer' })], nextBefore: null };
      }),
      decide: mock.fn<ChatApi['decide']>(async (id) => reply(id, { status: 'working' })),
    replace: mock.fn<ChatApi['replace']>(rejected),
    });
    const session = open(api);
    await until(session, isReady);

    isReachable = false;
    session.retry();
    assert.equal(textIs('Good answer')(session.getState()), false);

    const { messages } = await until(session, ({ notice }) => notice !== null);
    assert.deepEqual(lastReply(messages), reply('r', { text: 'Good answer' }));
    session.close();
  });

  it('keeps the good answer when several changes to it fail', TEST, async () => {
    const page = { messages: [question('q'), reply('r', { text: 'Good answer' })], nextBefore: null };
    const api = createApi({ loadPage: mock.fn<ChatApi['loadPage']>(async () => page) });
    api.replace.mock.mockImplementation(rejected);
    api.act.mock.mockImplementation(rejected);
    const session = open(api);
    await until(session, isReady);
    api.loadPage.mock.mockImplementation(rejected);

    session.retry();
    session.pause();
    await until(session, ({ notice }) => notice !== null);
    await new Promise((resolve) => setTimeout(resolve, 10));

    assert.deepEqual(session.getState().messages, page.messages);
    assert.equal(api.act.mock.callCount(), 0);
    session.close();
  });

  it('gives the reason of the server, asks only once, and hands the message back', TEST, async () => {
    const words = { title: 'Not all of these files are there any more.' };
    const api = createApi({
      send: mock.fn<ChatApi['send']>(() => Promise.reject(new ChatError('rejected', '', 409, { words }))),
    });
    const session = open(api);
    await until(session, isReady);
    session.send('Read this');
    const { messages } = await until(session, sentAs('refused'));
    const [refused] = messages;
    assert.deepEqual(refused.role === 'user' && refused.problem, words);
    assert.equal(api.send.mock.callCount(), 1);

    assert.equal(session.takeBack(refused.id)?.text, 'Read this');
    assert.deepEqual(session.getState().messages, []);
    assert.equal(session.takeBack(refused.id), null);
    session.close();
  });

  it('keeps a message for later when the day is used up', TEST, async () => {
    const words = { title: 'That is all for today', advice: 'You can write again at 12:00 am.' };
    const api = createApi();
    api.send.mock.mockImplementationOnce(() => Promise.reject(new ChatError('limited', '', 429, { words })));
    const session = open(api);
    await until(session, isReady);
    session.send('Plan my week');
    const { messages } = await until(session, sentAs('held'));
    assert.deepEqual(messages[0].role === 'user' && messages[0].problem, words);
    await wait(50);
    assert.equal(api.send.mock.callCount(), 1);

    session.sendAgain(messages[0].id);
    const after = await until(session, lastIs('finished'));
    assert.equal(after.messages[0].role === 'user' && after.messages[0].problem, undefined);
    assert.deepEqual(askedOf(api.send), askedOf(api.send, 1));
    session.close();
  });

  it('gets a message through while the server starts again', TEST, async () => {
    const api = createApi();
    for (const call of [0, 1]) api.send.mock.mockImplementationOnce(lost, call);
    const session = open(api);
    await until(session, isReady);
    session.send('Hi');
    await until(session, ({ isConnectionLost }) => isConnectionLost);
    const { messages, isConnectionLost } = await until(session, lastIs('finished'));
    assert.equal(messages[0].role === 'user' && messages[0].delivery, undefined);
    assert.equal(isConnectionLost, false);
    session.close();
  });

  it('sends what the user wrote just before they left the app, once they are back', TEST, async () => {
    const api = createApi();
    let cut = () => {};
    api.send.mock.mockImplementationOnce(
      () => new Promise((_, reject) => { cut = () => reject(new ChatError('unreachable')); }),
    );
    const session = open(api);
    await until(session, isReady);
    session.send('Book a cab');
    await wait(5);
    session.close();
    cut();
    await wait(50);
    assert.equal(api.send.mock.callCount(), 1);

    session.open();
    await until(session, lastIs('finished'));
    assert.equal(api.send.mock.callCount(), 2);
    session.close();
  });

  it('leaves a message to the user when they come back much later', TEST, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const api = createApi();
    let cut = () => {};
    api.send.mock.mockImplementationOnce(
      () => new Promise((_, reject) => { cut = () => reject(new ChatError('unreachable')); }),
    );
    const session = open(api);
    await until(session, isReady);
    session.send('Book a cab for 6');
    await wait(5);
    session.close();
    cut();
    await wait(5);
    t.mock.timers.setTime(Date.now() + 60 * 60_000);
    session.open();
    await until(session, sentAs('failed'));
    await wait(20);
    assert.equal(api.send.mock.callCount(), 1);
    session.close();
  });

  it('does not wait for a request from before the app was away', TEST, async () => {
    const hangs = (signal: AbortSignal) =>
      new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(new ChatError('unreachable')));
      });
    const api = createApi();
    api.loadPage.mock.mockImplementationOnce((_before, signal) => hangs(signal));
    api.send.mock.mockImplementationOnce((_message, signal) => hangs(signal));
    const session = open(api);
    await wait(5);
    session.close();
    session.open();
    await until(session, isReady);

    session.send('Hi');
    await wait(5);
    session.close();
    session.open();
    await until(session, lastIs('finished'));
    session.close();
  });

  it('says that it is on our side when the server has trouble', TEST, async () => {
    const api = createApi();
    api.loadPage.mock.mockImplementation(() => Promise.reject(new ChatError('rejected', '', 502)));
    const session = open(api);
    const { loadError } = await until(session, (state) => state.loadError !== null);
    assert.equal(loadError?.title, 'Your chat could not be loaded');
    session.close();
  });

  it('forgets old pages in a chat that has grown for weeks, unless the user reads there', TEST, async () => {
    const all = Array.from({ length: 400 }, (_, index) => question(`m${index}`));
    for (const isReadingBack of [false, true]) {
      const api = createApi({
        loadPage: mock.fn<ChatApi['loadPage']>(async (before) =>
          before === null
            ? { messages: all.slice(-50), nextBefore: 350 }
            : { messages: all.slice(0, 350), nextBefore: null },
        ),
      });
      const session = open(api);
      await until(session, isReady);
      await session.loadOlder();
      assert.equal(session.getState().messages.length, 400);
      session.setReadingBack(isReadingBack);
      session.open();
      await until(session, () => api.loadPage.mock.callCount() === 3);
      await wait(5);
      const { messages, nextBefore } = session.getState();
      assert.deepEqual([messages.length, nextBefore], isReadingBack ? [400, null] : [50, 350]);
      session.close();
    }
  });

  describe('what is kept while the app is closed', () => {
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const unsent = (id: string, minutes: number, change: Partial<UserMessage> = {}): Unsent => ({
      message: { id, role: 'user', text: id, createdAt: minutesAgo(minutes), delivery: 'sending', ...change },
      reply: reply(`${id}-reply`, { status: 'working' }),
      isAgain: false,
    });
    function createKeeper(...list: Unsent[]) {
      const kept = new Map(list.map((one) => [one.message.id, one]));
      const keeper: Keeper = {
        read: () => [...kept.values()],
        keep: (one) => void kept.set(one.message.id, one),
        forget: (id) => void kept.delete(id),
      };
      return { kept, keeper };
    }

    it('goes out by itself in its order, when it is not too old', TEST, async () => {
      const { kept, keeper } = createKeeper(unsent('first', 2), unsent('second', 1), unsent('old', 60));
      const api = createApi();
      const session = new ChatSession(api, () => `id-${(nextId += 1)}`, keeper);
      session.open();
      await until(session, () => api.send.mock.callCount() === 2 && kept.size === 1);
      assert.deepEqual(api.send.mock.calls.map(({ arguments: [{ id }] }) => id), ['first', 'second']);
      const old = session.getState().messages.find(({ id }) => id === 'old');
      assert.equal(old?.role === 'user' && old.delivery, 'failed');
      session.close();
    });

    it('is dropped when the server has it already', TEST, async () => {
      const { kept, keeper } = createKeeper(unsent('there', 1));
      const api = createApi({
        loadPage: mock.fn<ChatApi['loadPage']>(async () => ({
          messages: [question('there'), reply('there-reply', { text: 'Hello' })],
          nextBefore: null,
        })),
      });
      const session = new ChatSession(api, () => 'id', keeper);
      session.open();
      const { messages } = await until(session, isReady);
      assert.deepEqual(messages.map(({ id }) => id), ['there', 'there-reply']);
      assert.equal(api.send.mock.callCount(), 0);
      assert.equal(kept.size, 0);
      session.close();
    });

    it('has a message until the server has it, and what became of it', TEST, async () => {
      const { kept, keeper } = createKeeper();
      const api = createApi();
      const session = new ChatSession(api, () => `id-${(nextId += 1)}`, keeper);
      session.open();
      await until(session, isReady);
      session.send('Hi');
      assert.equal(kept.size, 1);
      await until(session, lastIs('finished'));
      assert.equal(kept.size, 0);

      api.send.mock.mockImplementation(rejected);
      session.send('No');
      await until(session, sentAs('refused'));
      assert.equal([...kept.values()][0].message.delivery, 'refused');
      session.close();
    });

    it('is tried only once more by itself, however often the chat is opened', { timeout: 10_000 }, async (t) => {
      const { keeper } = createKeeper(unsent('lost', 1));
      const api = createApi({ send: mock.fn<ChatApi['send']>(lost) });
      t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
      const session = new ChatSession(api, () => 'id', keeper);
      session.open();
      const settle = async () => {
        for (let turn = 0; turn < 50; turn += 1) await new Promise(setImmediate);
      };
      for (let second = 0; second < 90; second += 1) {
        await settle();
        t.mock.timers.tick(1_000);
      }
      const tries = api.send.mock.callCount();
      assert.ok(tries > 3 && tries < 10, `${tries} tries`);
      session.open();
      await settle();
      assert.equal(api.send.mock.callCount(), tries);
      session.close();
    });
  });

  describe('longer work', () => {
    const internships = { id: 'job', title: 'Researching internships' };

    it('shows what goes on after a reply, and the answer once it is there', TEST, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const page = { messages: [question('q'), reply('r', { text: 'On it.' })], nextBefore: null };
      const news = { work: [internships], latestId: 'r', waitingId: null };
      const api = createApi({
        loadPage: mock.fn<ChatApi['loadPage']>(async () => page),
        loadWork: mock.fn<ChatApi['loadWork']>(async () => news),
      });
      const session = open(api);
      await until(session, ({ work }) => work.length === 1);

      const answer = reply('job', { text: 'Apply at Acme.' });
      api.loadPage.mock.mockImplementation(async () => ({ ...page, messages: [...page.messages, answer] }));
      api.loadWork.mock.mockImplementation(async () => ({ work: [], latestId: 'job', waitingId: null }));
      const seen: string[] = [];
      session.subscribe(() => {
        const { work, messages } = session.getState();
        seen.push(`${work.length} ${messages.length}`);
      });
      t.mock.timers.tick(3_000);

      const { messages } = await until(session, ({ work }) => work.length === 0);
      assert.equal(lastReply(messages).text, 'Apply at Acme.');
      // The line goes in the moment the answer comes, never before it.
      assert.equal(seen.includes('0 2'), false);
      session.close();
    });

    it('finds an answer that came just before the user sent something', TEST, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const page = { messages: [question('q'), reply('r', { text: 'On it.' })], nextBefore: null };
      const api = createApi({
        loadPage: mock.fn<ChatApi['loadPage']>(async () => page),
        loadWork: mock.fn<ChatApi['loadWork']>(async () => ({ work: [internships], latestId: 'r', waitingId: null })),
      });
      const session = open(api);
      await until(session, ({ work }) => work.length === 1);

      const answer = reply('job', { text: 'Apply at Acme.' });
      api.send.mock.mockImplementation(async ({ id, replyId, text }) => {
        const sent = [question(id, text), reply(replyId, { text: 'Hello' })];
        api.loadPage.mock.mockImplementation(async () => ({
          ...page,
          messages: [...page.messages, answer, ...sent],
        }));
        api.loadWork.mock.mockImplementation(async () => ({ work: [], latestId: replyId, waitingId: null }));
        return sent;
      });
      session.send('Hi');

      const { messages } = await until(session, textIs('Apply at Acme.'));
      assert.deepEqual(messages.map(({ text }) => text), ['q', 'On it.', 'Apply at Acme.', 'Hi', 'Hello']);
      session.close();
    });

    it('asks now and then when nothing goes on, and not at all after it is closed', TEST, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const api = createApi();
      const session = open(api);
      // Nothing changes on the screen, so there is no change to wait for.
      while (api.loadWork.mock.callCount() < 1) await new Promise(setImmediate);
      await new Promise(setImmediate);
      t.mock.timers.tick(14_000);
      await new Promise(setImmediate);
      assert.equal(api.loadWork.mock.callCount(), 1);
      t.mock.timers.tick(1_000);
      while (api.loadWork.mock.callCount() < 2) await new Promise(setImmediate);

      api.loadWork.mock.mockImplementation(async () => ({ work: [internships], latestId: null, waitingId: null }));
      session.open();
      await until(session, ({ work }) => work.length === 1);
      session.close();
      t.mock.timers.tick(60_000);
      await new Promise(setImmediate);
      assert.equal(api.loadWork.mock.callCount(), 3);
    });

    it('goes on asking after a request was refused', TEST, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const api = createApi({ loadWork: mock.fn<ChatApi['loadWork']>(() => Promise.reject(new ChatError('signed-out'))) });
      const session = open(api);
      while (api.loadWork.mock.callCount() < 1) await new Promise(setImmediate);
      await new Promise(setImmediate);
      api.loadWork.mock.mockImplementation(async () => ({ work: [internships], latestId: null, waitingId: null }));
      t.mock.timers.tick(15_000);
      await until(session, ({ work }) => work.length === 1);
      session.close();
    });

    it('asks only once a minute while nobody sees the page', TEST, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const api = createApi({
        loadWork: mock.fn<ChatApi['loadWork']>(async () => ({ work: [internships], latestId: null, waitingId: null })),
      });
      const session = open(api);
      session.setHidden(true);
      await until(session, ({ work }) => work.length === 1);
      await new Promise(setImmediate);
      t.mock.timers.tick(59_000);
      await new Promise(setImmediate);
      assert.equal(api.loadWork.mock.callCount(), 1);
      t.mock.timers.tick(1_000);
      while (api.loadWork.mock.callCount() < 2) await new Promise(setImmediate);
      session.close();
    });

    it('shows a reminder that comes while the chat is open', TEST, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const page = { messages: [question('q'), reply('r', { text: 'Done.' })], nextBefore: null };
      const api = createApi({
        loadPage: mock.fn<ChatApi['loadPage']>(async () => page),
        loadWork: mock.fn<ChatApi['loadWork']>(async () => ({ work: [], latestId: 'r', waitingId: null })),
      });
      const session = open(api);
      while (api.loadWork.mock.callCount() < 1) await new Promise(setImmediate);
      await new Promise(setImmediate);

      const reminder = reply('due', { text: 'Reminder: Drink water' });
      api.loadPage.mock.mockImplementation(async () => ({ ...page, messages: [...page.messages, reminder] }));
      api.loadWork.mock.mockImplementation(async () => ({ work: [], latestId: 'due', waitingId: null }));
      t.mock.timers.tick(15_000);
      await until(session, textIs('Reminder: Drink water'));
      session.close();
    });

    it('stops it at once, and shows it again when that does not get through', TEST, async () => {
      const api = createApi({
        loadWork: mock.fn<ChatApi['loadWork']>(async () => ({ work: [internships], latestId: null, waitingId: null })),
        stopWork: mock.fn<ChatApi['stopWork']>(rejected),
      });
      const session = open(api);
      await until(session, ({ work }) => work.length === 1);

      void session.stopWork();
      assert.deepEqual(session.getState().work, []);

      const { notice } = await until(session, ({ work }) => work.length === 1);
      assert.equal(notice?.title, 'Dolphin could not be stopped');
      session.close();
    });
  });

  describe('something to approve', () => {
    const asked = (id: string, change: Partial<Approval> = {}): Approval => ({
      id,
      tool: 'send_mail',
      subject: 'priya@example.com',
      app: { id: 'gmail', name: 'Gmail', account: 'asha@gmail.com' },
      status: 'pending',
      isAlways: false,
      outcome: null,
      at: 0,
      card: { title: 'Send this mail?', details: [], text: 'Hi', hint: null, isWarning: false, isRisky: false },
      scope: 'Send mail',
      ...change,
    });
    const waiting = (...approvals: Approval[]) => reply('r', { status: 'waiting', approvals });
    const statuses = (message: AssistantMessage) => message.approvals?.map(({ status }) => status);
    const news = (waitingId: string | null, latestId = 'r') =>
      mock.fn<ChatApi['loadWork']>(async () => ({ work: [], latestId, waitingId }));
    const pageOf = (...messages: ChatMessage[]) =>
      mock.fn<ChatApi['loadPage']>(async () => ({ messages, nextBefore: null }));

    it('goes on at once after a yes, and shows what the server says of it', TEST, async () => {
      const done = reply('r', { text: 'Sent.', approvals: [asked('a', { status: 'approved', outcome: 'done', card: null })] });
      const api = createApi({
        loadPage: pageOf(question('q'), waiting(asked('a'))),
        loadWork: news('r'),
        stream: mock.fn<ChatApi['stream']>(() => events({ type: 'reply', reply: done })),
      });
      const session = open(api);
      await until(session, isReady);
      session.decide('r', 'a', 'approve');
      const { messages } = session.getState();
      assert.equal(lastReply(messages).status, 'working');
      assert.deepEqual(statuses(lastReply(messages)), ['approved']);
      assert.equal(lastReply((await until(session, lastIs('finished'))).messages).text, 'Sent.');
      assert.deepEqual(askedOf(api.decide), ['r', 'a', 'approve']);
      session.close();
    });

    it('waits for the others, and "always" answers those of its kind', TEST, async () => {
      const other = asked('c', { scope: 'Move mail to trash or spam' });
      const api = createApi({
        loadPage: pageOf(question('q'), waiting(asked('a'), asked('b'), other)),
        loadWork: news('r'),
        decide: mock.fn<ChatApi['decide']>(() => new Promise(() => {})),
      });
      const session = open(api);
      await until(session, isReady);
      session.decide('r', 'a', 'always');
      assert.equal(lastReply(session.getState().messages).status, 'waiting');
      assert.deepEqual(statuses(lastReply(session.getState().messages)), ['approved', 'approved', 'pending']);
      session.decide('r', 'c', 'decline');
      assert.equal(lastReply(session.getState().messages).status, 'working');
      session.close();
    });

    it('brings the question back when the answer does not get through', TEST, async () => {
      const api = createApi({
        loadPage: pageOf(question('q'), waiting(asked('a'))),
        loadWork: news('r'),
        decide: mock.fn<ChatApi['decide']>(rejected),
      });
      const session = open(api);
      await until(session, isReady);
      session.decide('r', 'a', 'approve');
      const { messages, notice } = await until(session, (state) => state.notice !== null);
      assert.equal(notice?.title, 'Your answer did not get through');
      assert.deepEqual(statuses(lastReply(messages)), ['pending']);
      session.close();
    });

    it('is found during a call, also when the call or something else stands after it', () => {
      const messages = [question('q'), waiting(asked('a', { status: 'declined', card: null }), asked('b')), question('call'), reply('later')];
      assert.equal(askingReplyOf(messages)?.id, 'r');
      assert.equal(approvalIn(messages, 'b')?.status, 'pending');
      assert.equal(approvalIn(messages, 'nothing'), null);
      assert.equal(askingReplyOf([question('q'), waiting(asked('a', { status: 'expired', card: null }))]), null);
      // The same as long as nothing changes, so that nobody draws it again.
      assert.equal(askingReplyOf(messages), askingReplyOf(messages));
    });

    it('is over when the user writes something else', TEST, async () => {
      const api = createApi({ loadPage: pageOf(question('q'), waiting(asked('a'))), loadWork: news('r') });
      const session = open(api);
      await until(session, isReady);
      session.send('Make it friendlier');
      const before = session.getState().messages.find(({ id }) => id === 'r') as AssistantMessage;
      assert.equal(before.status, 'stopped');
      assert.deepEqual(statuses(before), ['cancelled']);
      session.close();
    });

    it('hears that it was answered on another device', TEST, async () => {
      let isAnswered = false;
      const done = reply('r', { text: 'Sent.', approvals: [asked('a', { status: 'approved', outcome: 'done', card: null })] });
      const api = createApi({
        loadPage: mock.fn<ChatApi['loadPage']>(async () => ({
          messages: [question('q'), isAnswered ? done : waiting(asked('a'))],
          nextBefore: null,
        })),
        loadWork: mock.fn<ChatApi['loadWork']>(async () => {
          isAnswered = true;
          return { work: [], latestId: 'r', waitingId: null };
        }),
      });
      const session = open(api);
      await until(session, lastIs('finished'));
      session.close();
    });

    it('does not load the chat again and again when two questions are open', TEST, async () => {
      const other = reply('s', { status: 'waiting', approvals: [asked('b')] });
      const api = createApi({
        loadPage: pageOf(question('q'), waiting(asked('a')), other),
        loadWork: news('s', 's'),
      });
      const session = open(api);
      await until(session, isReady);
      await wait(200);
      assert.ok(api.loadPage.mock.callCount() <= 2, `${api.loadPage.mock.callCount()} pages`);
      session.close();
    });

    it('goes to the end of the chat when a reminder came after it', TEST, async () => {
      const reminder = reply('reminder', { text: 'Call the bank' });
      let isDecided = false;
      const api = createApi({
        loadPage: mock.fn<ChatApi['loadPage']>(async () => ({
          messages: isDecided
            ? [question('q'), reminder, reply('r', { text: 'Sent.' })]
            : [question('q'), waiting(asked('a')), reminder],
          nextBefore: null,
        })),
        loadWork: news('r', 'reminder'),
        decide: mock.fn<ChatApi['decide']>(async () => {
          isDecided = true;
          return reply('r', { status: 'working' });
        }),
      });
      const session = open(api);
      await until(session, isReady);
      session.decide('r', 'a', 'approve');
      const { messages } = await until(session, (state) => state.messages.at(-1)?.id === 'r');
      assert.deepEqual(messages.map(({ id }) => id), ['q', 'reminder', 'r']);
      session.close();
    });
  });
});
