import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { AudioError, type AudioHandlers, chime, loudness, toFloats, toInts, toRate, toWav } from '@/lib/call/audio-types';
import { CallSession, type Line } from '@/lib/call/session';

class FakeLine implements Line {
  readyState: Line['readyState'] = 0;
  binaryType: BinaryType = 'blob';
  bufferedAmount = 0;
  sent: unknown[] = [];
  onopen: Line['onopen'] = null;
  onmessage: Line['onmessage'] = null;
  onclose: Line['onclose'] = null;
  isClosed = false;

  send(data: unknown) {
    this.sent.push(typeof data === 'string' ? JSON.parse(data) : data);
  }
  close() {
    this.isClosed = true;
  }
  open() {
    this.readyState = 1;
    this.onopen?.call(this as never, {} as Event);
  }
  hear(message: object | ArrayBuffer) {
    const data = message instanceof ArrayBuffer ? message : JSON.stringify(message);
    this.onmessage?.call(this as never, { data } as MessageEvent);
  }
  drop(code = 1006, reason = '') {
    this.readyState = 3;
    this.onclose?.call(this as never, { code, reason } as CloseEvent);
  }
}

const voice = { voice: 'ishita', pace: 'quick' };
const otherVoice = { voice: 'rahul', pace: 'quick' };

function setUp({ token = 'token' as string | null, audioError = null as AudioError | null } = {}) {
  const lines: FakeLine[] = [];
  const log: string[] = [];
  let handlers: AudioHandlers | undefined;
  const askedAfterRefusal: boolean[] = [];
  let chatChanges = 0;
  let picked = voice;
  const session = new CallSession({
    openAudio: async (given) => {
      if (audioError) throw audioError;
      handlers = given;
      return {
        play: () => log.push('play'),
        hold: () => log.push('hold'),
        goOn: () => log.push('goOn'),
        drop: () => log.push('drop'),
        levels: () => ({ user: 0.5, dolphin: 0.2 }),
        close: () => log.push('close'),
      };
    },
    openLine: () => {
      const line = new FakeLine();
      lines.push(line);
      return line;
    },
    getToken: async (wasRefused) => {
      askedAfterRefusal.push(wasRefused);
      return token;
    },
    createId: () => 'call-1',
    getVoice: () => picked,
    onChatChange: () => (chatChanges += 1),
  });
  return {
    session,
    lines,
    log,
    speak: () => handlers?.onSound(new ArrayBuffer(2)),
    take: () => handlers?.onTaken(),
    chatChanges: () => chatChanges,
    askedAfterRefusal,
    pick: (next: typeof voice) => (picked = next),
    phase: () => session.getState()?.phase ?? null,
  };
}

const settle = async () => {
  for (let turns = 0; turns < 10; turns += 1) await Promise.resolve();
};
async function pass(ms: number) {
  mock.timers.tick(ms);
  await settle();
}

async function talk(options?: Parameters<typeof setUp>[0]) {
  const call = setUp(options);
  await call.session.start();
  call.lines[0].open();
  call.lines[0].hear({ type: 'state', state: 'listening' });
  return call;
}

describe('CallSession', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));
  afterEach(() => mock.timers.reset());

  it('signs in with the first message, and begins when Dolphin picks up', async () => {
    const call = setUp();
    void call.session.start();
    assert.equal(call.phase(), 'connecting');
    await settle();
    call.lines[0].open();
    assert.deepEqual(call.lines[0].sent, [{ type: 'start', token: 'token', callId: 'call-1', ...voice }]);
    call.speak();
    assert.equal(call.lines[0].sent.length, 1);
    call.lines[0].hear({ type: 'state', state: 'speaking' });
    assert.equal(call.phase(), 'speaking');
    assert.deepEqual(call.log, ['play']);
    call.speak();
    assert.equal(call.lines[0].sent.length, 2);
  });

  it('plays, holds and forgets as it is told', async () => {
    const { lines, log, chatChanges } = await talk();
    lines[0].hear(new ArrayBuffer(4));
    for (const type of ['hold', 'goOn', 'drop']) lines[0].hear({ type });
    assert.deepEqual(log, ['play', 'play', 'hold', 'goOn', 'drop']);
    lines[0].hear({ type: 'chat' });
    assert.equal(chatChanges(), 1);
  });

  it('sends nothing while it is muted, or when the network cannot keep up', async () => {
    const { session, lines, speak } = await talk();
    session.setMuted(true);
    speak();
    assert.equal(session.levels().user, 0);
    assert.deepEqual(lines[0].sent.slice(1), [{ type: 'mute', isMuted: true }]);
    session.setMuted(false);
    lines[0].bufferedAmount = 1_000_000;
    speak();
    assert.equal(lines[0].sent.length, 3);
  });

  it('tells the server when the user picks another voice', async () => {
    const { session, lines } = await talk();
    session.changeVoice();
    assert.deepEqual(lines[0].sent.at(-1), { type: 'voice', ...voice });
  });

  it('tells it once Dolphin is back when the user picked it before that', async () => {
    const { session, lines, pick } = await talk();
    lines[0].drop();
    pick(otherVoice);
    session.changeVoice();
    await pass(700);
    lines[1].open();
    assert.equal(lines[1].sent.length, 1);
    lines[1].hear({ type: 'state', state: 'listening' });
    // The call goes on in the voice it had, whatever the new line starts with.
    assert.deepEqual(lines[1].sent.slice(1), [{ type: 'voice', ...otherVoice }]);
  });

  it('tells it once Dolphin picks up when the user picked it while it rang', async () => {
    const { session, lines, pick } = setUp();
    await session.start();
    lines[0].open();
    pick(otherVoice);
    session.changeVoice();
    lines[0].hear({ type: 'state', state: 'speaking' });
    assert.deepEqual(lines[0].sent.slice(1), [{ type: 'voice', ...otherVoice }]);
  });

  it('hangs up at once, and goes away after a moment', async () => {
    const { session, lines, log, phase, chatChanges } = await talk();
    session.hangUp();
    assert.deepEqual(lines[0].sent.at(-1), { type: 'end' });
    assert.equal(phase(), 'ended');
    // Until the server has saved it, the chat would still show it as going on.
    assert.equal(chatChanges(), 0);
    lines[0].hear({ type: 'ended', reason: 'hungUp', seconds: 5 });
    assert.ok(lines[0].isClosed);
    assert.equal(chatChanges(), 1);
    await pass(500);
    assert.equal(log.at(-1), 'close');
    await pass(500);
    assert.equal(phase(), null);
  });

  it('looks at the chat once the call is there, when the chat was busy at its end', async () => {
    const late = { type: 'ended', reason: 'goodbye', seconds: 5, isSaved: false };
    const byDolphin = await talk();
    byDolphin.lines[0].hear(late);
    assert.equal(byDolphin.phase(), 'ended');
    assert.equal(byDolphin.log.at(-1), 'play');
    assert.equal(byDolphin.chatChanges(), 0);
    assert.ok(!byDolphin.lines[0].isClosed);
    byDolphin.lines[0].drop(1000);
    assert.equal(byDolphin.chatChanges(), 1);

    const byUser = await talk();
    byUser.session.hangUp();
    byUser.lines[0].hear(late);
    await pass(10_000);
    assert.equal(byUser.chatChanges(), 0);
    byUser.lines[0].drop(1000);
    assert.equal(byUser.chatChanges(), 1);
  });

  it('looks at the chat all the same when the server does not say that it is over', async () => {
    const { session, lines, chatChanges } = await talk();
    session.hangUp();
    await pass(4_000);
    assert.ok(lines[0].isClosed);
    assert.equal(chatChanges(), 1);
  });

  it('calls again when the line breaks, and stays muted', async () => {
    const { session, lines, phase, log } = await talk();
    session.setMuted(true);
    lines[0].drop();
    assert.equal(phase(), 'reconnecting');
    assert.equal(log.at(-1), 'drop');
    await pass(700);
    lines[1].open();
    lines[1].hear({ type: 'state', state: 'listening' });
    assert.equal(phase(), 'listening');
    assert.deepEqual(lines[1].sent, [
      { type: 'start', token: 'token', callId: 'call-1', ...voice },
      { type: 'mute', isMuted: true },
    ]);
  });

  it('lets go of the last microphone before the next call opens one', async () => {
    const { session, log } = await talk();
    session.hangUp();
    assert.notEqual(log.at(-1), 'close');
    void session.start();
    assert.equal(log.at(-1), 'close');
    await pass(500);
    assert.equal(log.filter((entry) => entry === 'close').length, 1);
  });

  it('gets a new token once when the server does not take the one it has', async () => {
    const call = setUp();
    await call.session.start();
    call.lines[0].drop(4001);
    await settle();
    assert.equal(call.phase(), 'connecting');
    assert.deepEqual(call.askedAfterRefusal, [false, true]);
    call.lines[1].drop(4001);
    assert.equal(call.session.getState()?.problem?.title, 'You are signed out');
  });

  it('does not speak of a call that never was', async () => {
    const { session, lines } = setUp();
    await session.start();
    for (let tries = 0; tries < 40; tries += 1) {
      lines.at(-1)?.drop();
      await pass(700);
    }
    assert.equal(session.getState()?.problem?.title, 'Dolphin could not be reached');
  });

  it('gives up after a while, and says why', async () => {
    const { session, lines, phase } = await talk();
    lines[0].drop();
    for (let tries = 0; tries < 40; tries += 1) {
      await pass(700);
      lines.at(-1)?.drop();
    }
    assert.equal(phase(), 'ended');
    assert.equal(session.getState()?.problem?.title, 'The call was cut off');
    session.dismiss();
    assert.equal(phase(), null);
  });

  it('does not wait for a server that never answers', async () => {
    const call = setUp();
    await call.session.start();
    call.lines[0].open();
    await pass(8_000);
    assert.ok(call.lines[0].isClosed);
    await pass(700);
    assert.equal(call.lines.length, 2);
  });

  it('says what is wrong when there can be no call', async () => {
    const title = (call: ReturnType<typeof setUp>) => call.session.getState()?.problem?.title;

    const blocked = setUp({ audioError: new AudioError('blocked') });
    await blocked.session.start();
    assert.equal(title(blocked), 'Dolphin cannot hear you');
    assert.equal(blocked.lines.length, 0);

    const signedOut = setUp({ token: null });
    await signedOut.session.start();
    assert.equal(title(signedOut), 'You are signed out');

    const refused = setUp();
    await refused.session.start();
    refused.lines[0].drop(4000, 'limit');
    assert.equal(title(refused), 'That was all the talking for today');
    await pass(5_000);
    assert.equal(refused.phase(), 'ended');
  });

  it('ends when Dolphin hangs up, or something else takes the microphone', async () => {
    const goodbye = await talk();
    goodbye.lines[0].hear({ type: 'ended', reason: 'goodbye', seconds: 5 });
    assert.equal(goodbye.phase(), 'ended');
    assert.equal(goodbye.session.getState()?.problem, null);

    const taken = await talk();
    taken.take();
    assert.equal(taken.phase(), 'ended');
  });

  it('closes the microphone when the user hangs up before it was open', async () => {
    const call = setUp();
    const starting = call.session.start();
    call.session.hangUp();
    await starting;
    assert.deepEqual(call.log, ['close']);
    assert.equal(call.lines.length, 0);
  });
});

describe('sound', () => {
  it('goes to 16 bit and back, and never past the loudest', () => {
    assert.deepEqual([...new Int16Array(toInts(Float32Array.from([0, 1, -2])))], [0, 32_767, -32_767]);
    assert.ok(Math.abs(toFloats(toInts(Float32Array.from([0.5])))[0] - 0.5) < 0.001);
  });

  it('goes to another rate without changing how it sounds', () => {
    const third = toRate(Float32Array.from([0, 0.3, 0.6, 0.6, 0.3, 0]), 48_000, 16_000);
    assert.deepEqual([...third].map((sample) => sample.toFixed(1)), ['0.3', '0.3']);
    assert.equal(toRate(new Float32Array(4_410), 44_100, 16_000).length, 1_600);
  });

  it('makes a file that a player can read', () => {
    const file = toWav(new Uint8Array([1, 2, 3, 4]), 24_000);
    const text = (at: number, end: number) => String.fromCharCode(...file.subarray(at, end));
    assert.deepEqual([text(0, 4), text(8, 16), text(36, 40)], ['RIFF', 'WAVEfmt ', 'data']);
    const head = new DataView(file.buffer);
    assert.deepEqual([head.getUint32(4, true), head.getUint32(24, true), head.getUint32(40, true)], [40, 24_000, 4]);
    assert.deepEqual([...file.subarray(44)], [1, 2, 3, 4]);
  });

  it('tells silence from a voice', () => {
    assert.equal(loudness(new Float32Array(100)), 0);
    assert.ok(loudness(new Float32Array(100).fill(0.2)) > 0.8);
    assert.ok(loudness(toFloats(chime('start'))) > 0.3);
  });
});
