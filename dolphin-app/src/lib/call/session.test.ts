import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { AudioError, type AudioHandlers, chime, loudness, toFloats, toInts, toRate, toWav } from '@/lib/call/audio-types';
import { CallSession, type Line } from '@/lib/call/session';

class FakeLine implements Line {
  readyState: Line['readyState'] = 0;
  binaryType: BinaryType = 'blob';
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

interface SetUp {
  token?: string | null;
  audioError?: AudioError | null;
  /** When the microphone is opened again. */
  micError?: AudioError | null;
}

function setUp({ token = 'token', audioError = null, micError = null }: SetUp = {}) {
  const lines: FakeLine[] = [];
  const log: string[] = [];
  let handlers: AudioHandlers | undefined;
  const askedAfterRefusal: boolean[] = [];
  let chatChanges = 0;
  let picked = voice;
  let getToken = async (): Promise<string | null> => token;
  const session = new CallSession({
    openAudio: async (given) => {
      if (audioError) throw audioError;
      handlers = given;
      return {
        takesTurns: false,
        settings: { device: 'web', rate: 48_000, cancelsEcho: true, suppressesNoise: true, controlsGain: true },
        play: () => log.push('play'),
        chime: () => log.push('chime'),
        hold: () => log.push('hold'),
        goOn: () => log.push('goOn'),
        drop: () => log.push('drop'),
        levels: () => ({ user: 0.5, dolphin: 0.2 }),
        listenAgain: async () => {
          if (micError) throw micError;
          log.push('listen');
        },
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
      return getToken();
    },
    createId: () => 'call-1',
    getVoice: () => picked,
    onChatChange: () => (chatChanges += 1),
  });
  return {
    session,
    lines,
    log,
    speak: (sound = new ArrayBuffer(2)) => handlers?.onSound(sound),
    take: () => handlers?.onTaken(),
    goDeaf: (isDeaf: boolean) => handlers?.onDeaf(isDeaf),
    haveNoToken: () => (getToken = () => new Promise(() => {})),
    chatChanges: () => chatChanges,
    askedAfterRefusal,
    pick: (next: typeof voice) => (picked = next),
    phase: () => session.getState()?.phase ?? null,
  };
}

const start = (receivedBytes: number) => ({ type: 'start', token: 'token', callId: 'call-1', ...voice, receivedBytes });
const soundIn = (line: FakeLine) => line.sent.filter((message) => message instanceof ArrayBuffer);
const noise = (level: number) => toInts(Float32Array.from({ length: 640 }, (_, at) => (at % 2 ? level : -level)));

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
    assert.deepEqual(call.lines[0].sent, [start(0)]);
    call.speak();
    assert.equal(call.lines[0].sent.length, 1);
    call.lines[0].hear({ type: 'state', state: 'speaking' });
    assert.equal(call.phase(), 'speaking');
    assert.deepEqual(call.log, ['chime']);
    call.speak();
    assert.equal(call.lines[0].sent.length, 2);
  });

  it('plays, holds and forgets as it is told', async () => {
    const { lines, log, chatChanges } = await talk();
    lines[0].hear(new ArrayBuffer(4));
    for (const type of ['hold', 'goOn', 'drop']) lines[0].hear({ type });
    assert.deepEqual(log, ['chime', 'play', 'hold', 'goOn', 'drop']);
    lines[0].hear({ type: 'chat' });
    assert.equal(chatChanges(), 1);
  });

  it('sends nothing while it is muted', async () => {
    const { session, lines, speak } = await talk();
    session.setMuted(true);
    speak();
    assert.equal(session.levels().user, 0);
    assert.deepEqual(lines[0].sent.slice(1), [{ type: 'mute', isMuted: true }]);
    session.setMuted(false);
    speak();
    assert.equal(lines[0].sent.length, 4);
  });

  it('leaves out what a slow network cannot take, until the server has caught up', async () => {
    const { lines, speak } = await talk();
    const second = () => speak(new ArrayBuffer(32_000));
    // A server of before the beats says nothing of it, and gets everything.
    for (let times = 0; times < 10; times += 1) second();
    assert.equal(soundIn(lines[0]).length, 10);

    lines[0].hear({ type: 'beat', heardBytes: 10 * 32_000 });
    for (let times = 0; times < 6; times += 1) second();
    assert.equal(soundIn(lines[0]).length, 14);
    lines[0].hear({ type: 'beat', heardBytes: 14 * 32_000 });
    second();
    assert.equal(soundIn(lines[0]).length, 15);

    // While Dolphin's voice comes, the next beat waits behind it and nobody can tell.
    lines[0].hear(new ArrayBuffer(480_000));
    for (let times = 0; times < 6; times += 1) second();
    assert.equal(soundIn(lines[0]).length, 21);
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
    assert.equal(byDolphin.log.at(-1), 'chime');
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
    // What is here of Dolphin's voice is still good.
    assert.equal(log.at(-1), 'goOn');
    await pass(700);
    lines[1].open();
    lines[1].hear({ type: 'state', state: 'listening' });
    assert.equal(phase(), 'listening');
    assert.deepEqual(lines[1].sent, [start(0), { type: 'mute', isMuted: true }]);
  });

  it('says how much of Dolphin has arrived, over all lines, and forgets it only when it is told', async () => {
    const { lines, log } = await talk();
    lines[0].hear(new ArrayBuffer(3_000));
    lines[0].drop();
    await pass(700);
    lines[1].open();
    lines[1].hear({ type: 'state', state: 'speaking' });
    lines[1].hear(new ArrayBuffer(500));
    lines[1].drop();
    await pass(700);
    lines[2].open();
    assert.deepEqual(lines[2].sent, [start(3_500)]);
    assert.ok(!log.includes('drop'));
    lines[2].hear({ type: 'drop' });
    assert.equal(log.at(-1), 'drop');
  });

  it('calls again at once, and then takes its time', async () => {
    const { lines } = await talk();
    await pass(5_000);
    lines[0].drop();
    await pass(0);
    assert.equal(lines.length, 2);
    lines[1].drop();
    await pass(600);
    assert.equal(lines.length, 2);
    await pass(100);
    assert.equal(lines.length, 3);
  });

  it('sends what was said while there was no line, right after the first message of the new one', async () => {
    const { lines, speak } = await talk();
    const words = [2, 4, 6].map((size) => new ArrayBuffer(size));
    speak(words[0]);
    lines[0].drop();
    speak(words[1]);
    await pass(700);
    lines[1].open();
    speak(words[2]);
    assert.deepEqual(lines[1].sent, [start(0)]);
    lines[1].hear({ type: 'state', state: 'listening' });
    assert.deepEqual(soundIn(lines[1]), [words[1], words[2]]);
    speak(words[0]);
    assert.equal(soundIn(lines[1]).length, 3);
  });

  it('keeps the newest 8 seconds of that, and nothing of a user who is muted', async () => {
    const { session, lines, speak } = await talk();
    lines[0].drop();
    for (let second = 0; second < 12; second += 1) speak(new ArrayBuffer(32_000));
    await pass(700);
    lines[1].open();
    lines[1].hear({ type: 'state', state: 'listening' });
    assert.equal(soundIn(lines[1]).length, 8);

    lines[1].drop();
    speak();
    session.setMuted(true);
    speak();
    await pass(700);
    lines[2].open();
    lines[2].hear({ type: 'state', state: 'listening' });
    assert.deepEqual(lines[2].sent, [start(0), { type: 'mute', isMuted: true }]);
  });

  it('notices a line that is dead without saying so, and sends again what was lost in it', async () => {
    const { lines, speak, phase } = await talk();
    const second = () => speak(new ArrayBuffer(32_000));
    second();
    await pass(1_000);
    lines[0].hear({ type: 'beat', heardBytes: 32_000 });
    for (let seconds = 0; seconds < 6; seconds += 1) {
      assert.equal(phase(), 'listening');
      second();
      await pass(1_000);
    }
    assert.equal(phase(), 'reconnecting');
    assert.ok(lines[0].isClosed);
    await pass(0);
    lines[1].open();
    lines[1].hear({ type: 'state', state: 'listening' });
    assert.equal(soundIn(lines[1]).length, 6);

    // The next one dies before its first beat, and takes all of that along.
    second();
    await pass(6_000);
    assert.equal(phase(), 'reconnecting');
    await pass(0);
    lines[2].open();
    lines[2].hear({ type: 'state', state: 'listening' });
    assert.equal(soundIn(lines[2]).length, 7);
  });

  it('lets a server be quiet that never sent a beat', async () => {
    const { lines, phase } = await talk();
    await pass(60_000);
    assert.equal(phase(), 'listening');
    assert.equal(lines.length, 1);
  });

  it('does not wait for a sign-in that cannot be renewed', async () => {
    const call = await talk();
    call.haveNoToken();
    call.lines[0].drop();
    await pass(700);
    // The one it has is still good.
    assert.equal(call.lines.length, 2);

    const other = setUp();
    other.haveNoToken();
    void other.session.start();
    await settle();
    for (let tries = 0; tries < 6; tries += 1) await pass(5_000);
    assert.equal(other.session.getState()?.problem?.title, 'Dolphin could not be reached');
    await pass(0);
    assert.equal(other.log.at(-1), 'close');
  });

  it('says so when the microphone gives nothing, and opens it again', async () => {
    const { session, goDeaf, log, phase } = await talk();
    goDeaf(true);
    assert.equal(session.getState()?.isDeaf, true);
    await session.listenAgain();
    assert.equal(log.at(-1), 'listen');
    goDeaf(false);
    assert.equal(session.getState()?.isDeaf, false);
    assert.equal(phase(), 'listening');

    const refused = await talk({ micError: new AudioError('refused') });
    await refused.session.listenAgain();
    assert.equal(refused.session.getState()?.problem?.title, 'Your browser blocks the microphone');
  });

  it('tells how well it could hear, in numbers, just before it hangs up', async () => {
    const { session, lines, speak, goDeaf } = await talk();
    for (let times = 0; times < 6; times += 1) speak(noise(0.2));
    for (let times = 0; times < 14; times += 1) speak(noise(0.001));
    lines[0].hear({ type: 'state', state: 'speaking' });
    speak(noise(0.02));
    goDeaf(true);
    lines[0].drop();
    await pass(1_500);
    lines[1].open();
    lines[1].hear({ type: 'state', state: 'listening' });
    session.hangUp();
    const [report, end] = lines[1].sent.slice(-2);
    assert.deepEqual(report, {
      type: 'report',
      device: 'web',
      rate: 48_000,
      cancelsEcho: true,
      suppressesNoise: true,
      controlsGain: true,
      takesTurns: false,
      seconds: 2,
      quietShare: 0.7,
      roomLevel: -60,
      usualLevel: -14,
      loudestLevel: -14,
      levelWhileDolphinSpeaks: -34,
      timesDeaf: 1,
      breaks: 1,
      longestBreakMs: 1_500,
      leftOutMs: 0,
    });
    assert.ok(JSON.stringify(report).length < 1_000);
    assert.deepEqual(end, { type: 'end' });

    const byDolphin = await talk();
    byDolphin.lines[0].hear({ type: 'ended', reason: 'silence', seconds: 60 });
    const last = byDolphin.lines[0].sent.at(-1) as { type: string; usualLevel: number | null };
    assert.deepEqual([last.type, last.usualLevel], ['report', null]);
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
    assert.equal(blocked.session.getState()?.problem?.next, 'settings');
    assert.equal(blocked.lines.length, 0);

    const signedOut = setUp({ token: null });
    await signedOut.session.start();
    assert.equal(title(signedOut), 'You are signed out');

    const refused = setUp();
    await refused.session.start();
    refused.lines[0].drop(4000, 'limit');
    assert.deepEqual(refused.session.getState()?.problem, {
      title: 'That was all the talking for today',
      advice: 'You can call again after midnight. The chat is always open.',
      next: 'nothing',
    });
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
    assert.deepEqual(taken.lines[0].sent.at(-1), { type: 'end' });
    assert.equal(taken.session.getState()?.problem?.title, 'Something else needed the microphone');
  });

  it('says why when the call ends somewhere else', async () => {
    const title = (call: ReturnType<typeof setUp>) => call.session.getState()?.problem?.title;

    const elsewhere = await talk();
    elsewhere.lines[0].hear({ type: 'ended', reason: 'elsewhere', seconds: 5 });
    assert.equal(title(elsewhere), 'You are on a call on another device');

    const givenUp = await talk();
    givenUp.lines[0].drop();
    await pass(700);
    givenUp.lines[1].drop(4000, 'over');
    assert.equal(title(givenUp), 'The call was cut off');

    const paused = setUp();
    await paused.session.start();
    paused.lines[0].drop(4000, 'paused');
    assert.equal(title(paused), 'Dolphin is taking a break');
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
