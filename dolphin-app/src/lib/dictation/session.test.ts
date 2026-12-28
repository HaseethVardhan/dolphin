import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { AudioError, type AudioHandlers } from '@/lib/call/audio-types';
import { type Dictated, DictationSession, joined, stopDictation } from '@/lib/dictation/session';
import type { Line } from '@/lib/line';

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
  say(...messages: object[]) {
    for (const message of messages) this.onmessage?.call(this as never, { data: JSON.stringify(message) } as MessageEvent);
  }
  drop(code = 1006, reason = '') {
    this.readyState = 3;
    this.onclose?.call(this as never, { code, reason } as CloseEvent);
  }
  /** The first byte of each piece of sound, which is its name in these tests. */
  heard() {
    return this.sent.filter((one) => one instanceof ArrayBuffer).map((sound) => new Uint8Array(sound as ArrayBuffer)[0]);
  }
  told() {
    return this.sent.filter((one) => !(one instanceof ArrayBuffer));
  }
}

const PIECE = 1_280;

function setUp({ audioError = null as AudioError | null } = {}) {
  const lines: FakeLine[] = [];
  const ends: Dictated[] = [];
  const asked: boolean[] = [];
  const microphones: { handlers: AudioHandlers; isClosed: boolean }[] = [];
  let getToken = async (): Promise<string | null> => 'token';
  let allow: Promise<void> = Promise.resolve();
  const session = new DictationSession({
    openAudio: async (handlers) => {
      await allow;
      if (audioError) throw audioError;
      const microphone = { handlers, isClosed: false };
      microphones.push(microphone);
      return { levels: () => ({ user: 0.5, dolphin: 0 }), close: () => (microphone.isClosed = true) } as never;
    },
    openLine: () => {
      const line = new FakeLine();
      lines.push(line);
      return line;
    },
    getToken: async (wasRefused) => {
      asked.push(wasRefused);
      return getToken();
    },
  });
  session.whenOver((dictated) => ends.push(dictated));
  return {
    session,
    lines,
    ends,
    asked,
    microphones,
    speak: (...names: number[]) => {
      for (const name of names) microphones.at(-1)?.handlers.onSound(new Uint8Array(PIECE).fill(name).buffer);
    },
    setToken: (next: typeof getToken) => (getToken = next),
    wait: (until: Promise<void>) => (allow = until),
  };
}

const settle = async () => {
  for (let turns = 0; turns < 12; turns += 1) await Promise.resolve();
};
async function pass(ms: number) {
  // In steps, because a timer can begin another one after a promise.
  for (let left = ms; left > 0; left -= 100) {
    mock.timers.tick(Math.min(left, 100));
    await settle();
  }
}
const START = { type: 'start', token: 'token' };
const END = { type: 'end' };

async function begin(options?: Parameters<typeof setUp>[0]) {
  const app = setUp(options);
  await app.session.start();
  await settle();
  app.lines[0]?.open();
  app.lines[0]?.say({ type: 'ready' });
  return app;
}

describe('joined', () => {
  it('puts texts together as a person would type them', () => {
    assert.equal(joined('', ' Hello. '), 'Hello.');
    assert.equal(joined('Dear Asha,', 'hello.'), 'Dear Asha, hello.');
    assert.equal(joined('A list:\n', 'milk'), 'A list:\nmilk');
    assert.equal(joined('Hello. ', ''), 'Hello. ');
    assert.equal(joined('  ', 'Hello.'), 'Hello.');
    assert.equal(joined('Hello.', '  '), 'Hello.');
  });
});

describe('DictationSession', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));
  afterEach(() => {
    stopDictation();
    mock.timers.reset();
  });

  it('shows the words while they come, and gives the text at the end', async () => {
    const app = setUp();
    const starting = app.session.start();
    assert.equal(app.session.getState()?.phase, 'starting');
    await starting;
    assert.equal(app.session.getState()?.phase, 'listening');
    // What is said before there is a line is not lost.
    app.speak(1, 2);
    await settle();
    const [line] = app.lines;
    line.open();
    assert.deepEqual([line.sent[0], line.heard()], [START, [1, 2]]);
    app.speak(3);
    assert.deepEqual(line.heard(), [1, 2, 3]);

    line.say({ type: 'ready' }, { type: 'words', text: 'kal milte' });
    assert.deepEqual(app.session.getState(), { phase: 'listening', text: '', words: 'kal milte', isDeaf: false, isAway: false });
    line.say({ type: 'text', text: 'कल मिलते हैं।', untilByte: PIECE * 2 }, { type: 'words', text: 'bring' });
    assert.deepEqual([app.session.getState()?.text, app.session.getState()?.words], ['कल मिलते हैं।', 'bring']);
    assert.equal(app.session.level(), 0.5);

    app.session.finish();
    assert.equal(app.microphones[0].isClosed, true, 'the microphone goes off at once');
    assert.deepEqual(line.told(), [START, END]);
    app.speak(4);
    assert.deepEqual(line.heard(), [1, 2, 3]);
    assert.deepEqual(app.ends, []);
    line.say({ type: 'text', text: 'Bring cake.', untilByte: PIECE * 3 }, { type: 'done', why: 'asked' });
    assert.deepEqual(app.ends, [{ text: 'कल मिलते हैं। Bring cake.', problem: null }]);
    assert.equal(app.session.getState(), null);
    assert.equal(line.isClosed, true);
  });

  it('sends only what is no text yet when the line breaks, so that nothing is lost or comes twice', async () => {
    const app = await begin();
    app.speak(1, 2, 3);
    app.lines[0].say({ type: 'text', text: 'One.', untilByte: PIECE * 2 });
    app.lines[0].drop();
    app.speak(4);
    await pass(700);
    app.lines[1].open();
    assert.deepEqual(app.lines[1].heard(), [3, 4]);
    // The new line counts from its own beginning.
    app.lines[1].say({ type: 'ready' }, { type: 'text', text: 'Two.', untilByte: PIECE });
    app.speak(5);
    app.lines[1].drop(1012);
    await pass(700);
    app.lines[2].open();
    assert.deepEqual(app.lines[2].heard(), [4, 5]);
    app.lines[2].say({ type: 'ready' }, { type: 'text', text: 'Three.', untilByte: PIECE * 2 });
    app.session.finish();
    app.lines[2].say({ type: 'done', why: 'asked' });
    assert.deepEqual(app.ends, [{ text: 'One. Two. Three.', problem: null }]);
  });

  it('goes on after a break that comes while the last words are written', async () => {
    const app = await begin();
    app.speak(1);
    app.session.finish();
    app.lines[0].drop();
    await pass(700);
    app.lines[1].open();
    assert.deepEqual(app.lines[1].sent.map((one) => (one instanceof ArrayBuffer ? 'sound' : one)), [START, 'sound', END]);
    app.lines[1].say({ type: 'ready' }, { type: 'text', text: 'Hello.', untilByte: PIECE }, { type: 'done', why: 'asked' });
    assert.deepEqual(app.ends, [{ text: 'Hello.', problem: null }]);
  });

  it('takes a line that says nothing for dead, and says so only when it lasts', async () => {
    const app = await begin();
    app.speak(1);
    await pass(4_000);
    app.lines[0].say({ type: 'beat', heardBytes: 0 });
    await pass(5_900);
    assert.equal(app.lines.length, 1);
    await pass(900);
    assert.equal(app.lines[0].isClosed, true);
    assert.equal(app.lines.length, 2);
    assert.equal(app.session.getState()?.isAway, false);
    await pass(2_600);
    assert.equal(app.session.getState()?.isAway, true);
    app.lines[1].open();
    app.lines[1].say({ type: 'ready' });
    assert.equal(app.session.getState()?.isAway, false);
    assert.deepEqual(app.lines[1].heard(), [1]);
  });

  it('keeps what it has when the connection does not come back', async () => {
    const app = await begin();
    app.speak(1);
    app.lines[0].say({ type: 'text', text: 'One.', untilByte: PIECE }, { type: 'words', text: 'and tw' });
    app.lines[0].drop();
    const isOver = () => app.ends.length > 0;
    for (let tries = 0; tries < 40 && !isOver(); tries += 1) {
      await pass(700);
      // Nobody answers there, which is noticed only late.
      if (app.lines.length > 1) await pass(10_000);
    }
    assert.equal(app.ends.length, 1);
    assert.equal(app.ends[0].text, 'One. and tw');
    assert.match(app.ends[0].problem ?? '', /last words may be missing/);
    assert.equal(app.microphones[0].isClosed, true);
  });

  it('keeps everything while there is no network, though each try fails at once', async () => {
    const app = await begin();
    app.speak(1);
    app.lines[0].drop();
    const fail = async (ms: number) => {
      for (let gone = 0; gone < ms; gone += 700) {
        await pass(700);
        app.lines.at(-1)?.drop();
      }
    };
    await fail(15_000);
    app.speak(2);
    assert.ok(app.lines.length > 15);
    assert.deepEqual([app.ends.length, app.microphones[0].isClosed, app.session.getState()?.isAway], [0, false, true]);
    await pass(700);
    const line = app.lines.at(-1)!;
    line.open();
    line.say({ type: 'ready' });
    assert.deepEqual(line.heard(), [1, 2]);
    line.say({ type: 'text', text: 'One two.', untilByte: PIECE * 2 });

    // And it does not go on for ever.
    line.drop();
    await fail(23_000);
    assert.equal(app.ends.length, 1);
    assert.equal(app.ends[0].text, 'One two.');
    assert.match(app.ends[0].problem ?? '', /may be missing/);
  });

  it('waits as long for a line when the user has finished meanwhile', async () => {
    const app = await begin();
    app.speak(1);
    app.lines[0].drop();
    app.session.finish();
    for (let gone = 0; gone < 14_000; gone += 700) {
      await pass(700);
      app.lines.at(-1)?.drop();
    }
    assert.equal(app.ends.length, 0);
    await pass(700);
    const line = app.lines.at(-1)!;
    line.open();
    line.say({ type: 'ready' }, { type: 'text', text: 'One.', untilByte: PIECE }, { type: 'done', why: 'asked' });
    assert.deepEqual(app.ends, [{ text: 'One.', problem: null }]);
  });

  it('stops trying when each line breaks at once', async () => {
    const app = await begin();
    app.speak(1);
    for (let breaks = 0; breaks < 6; breaks += 1) {
      app.lines[breaks].drop(1011);
      await pass(700);
      app.lines[breaks + 1]?.open();
      app.lines[breaks + 1]?.say({ type: 'ready' });
    }
    assert.equal(app.lines.length, 6);
    assert.match(app.ends[0].problem ?? '', /right now/);
  });

  it('waits for the last words as long as the sound still gets there', async () => {
    const app = await begin();
    app.speak(1, 2, 3);
    app.session.finish();
    for (const heardBytes of [100, 200, 300, 400]) {
      await pass(5_000);
      app.lines[0].say({ type: 'beat', heardBytes });
    }
    assert.equal(app.ends.length, 0);
    app.lines[0].say({ type: 'words', text: 'almost' });
    // The line is fine, but nothing comes of it.
    for (let beats = 0; beats < 8; beats += 1) {
      await pass(2_000);
      app.lines[0].say({ type: 'beat', heardBytes: 400 });
    }
    assert.equal(app.ends[0].text, 'almost');
    assert.match(app.ends[0].problem ?? '', /may be missing/);
  });

  it('says why it cannot be done', async () => {
    for (const [kind, words] of [['blocked', /settings of your phone/], ['refused', /browser blocks/], ['missing', /No microphone/], ['outdated', /too old/]] as const) {
      const app = await begin({ audioError: new AudioError(kind) });
      assert.match(app.ends[0].problem ?? '', words);
      assert.deepEqual([app.ends[0].text, app.lines.length, app.session.getState()], ['', 0, null]);
    }
    for (const [reason, words] of [['elsewhere', /somewhere else/], ['busy', /right now/], ['unavailable', /right now/]] as const) {
      const app = await begin();
      app.lines[0].drop(4000, reason);
      assert.match(app.ends[0].problem ?? '', words);
      await pass(3_000);
      assert.equal(app.lines.length, 1, 'and does not try again');
    }
  });

  it('tries once with a new token when the server refuses the old one', async () => {
    const app = setUp();
    await app.session.start();
    await settle();
    app.lines[0].open();
    app.lines[0].drop(4001);
    await settle();
    app.lines[1].open();
    app.lines[1].drop(4001);
    assert.deepEqual(app.asked, [false, true]);
    assert.match(app.ends[0].problem ?? '', /signed out/);

    app.setToken(async () => null);
    await app.session.start();
    await settle();
    assert.match(app.ends[1].problem ?? '', /signed out/);
  });

  it('says when nothing was heard, and when it ended by itself', async () => {
    const silent = await begin();
    silent.session.finish();
    silent.lines[0].say({ type: 'done', why: 'asked' });
    assert.match(silent.ends[0].problem ?? '', /no words/);

    const quiet = await begin();
    quiet.lines[0].say({ type: 'text', text: 'Hello.', untilByte: 0 }, { type: 'done', why: 'quiet' });
    assert.deepEqual(quiet.ends, [{ text: 'Hello.', problem: null }]);
    assert.equal(quiet.microphones[0].isClosed, true);

    const long = await begin();
    long.lines[0].say({ type: 'text', text: 'Hello.', untilByte: 0 }, { type: 'done', why: 'long' });
    assert.match(long.ends[0].problem ?? '', /Tap the microphone to go on/);

    const taken = await begin();
    taken.microphones[0].handlers.onTaken();
    taken.lines[0].say({ type: 'text', text: 'Hello.', untilByte: 0 }, { type: 'done', why: 'asked' });
    assert.deepEqual([taken.ends[0].text, /needed the microphone/.test(taken.ends[0].problem ?? '')], ['Hello.', true]);
  });

  it('forgets all of it when it is cancelled, also while the user is asked for the microphone', async () => {
    const app = await begin();
    app.speak(1);
    app.session.cancel();
    assert.deepEqual([app.ends, app.session.getState()], [[], null]);
    assert.ok(app.microphones[0].isClosed && app.lines[0].isClosed);
    app.lines[0].say({ type: 'text', text: 'late', untilByte: 0 });
    app.speak(2);
    assert.equal(app.session.getState(), null);

    let allow = () => {};
    app.wait(new Promise<void>((resolve) => (allow = resolve)));
    void app.session.start();
    app.session.cancel();
    allow();
    await settle();
    assert.equal(app.microphones[1].isClosed, true, 'a microphone that opens too late goes off again');
    assert.deepEqual([app.ends, app.lines.length], [[], 1]);

    // And nothing of that time gets into the next one.
    await app.session.start();
    app.microphones[1].handlers.onSound(new ArrayBuffer(PIECE));
    await settle();
    app.lines[1].open();
    assert.deepEqual(app.lines[1].heard(), []);
  });

  it('gives the microphone away for a call, and keeps what was said', async () => {
    const app = await begin();
    app.speak(1);
    stopDictation();
    assert.equal(app.microphones[0].isClosed, true);
    app.lines[0].say({ type: 'text', text: 'Hello.', untilByte: PIECE }, { type: 'done', why: 'asked' });
    assert.deepEqual(app.ends, [{ text: 'Hello.', problem: null }]);
    // With nobody dictating it does nothing.
    stopDictation();
  });

  it('keeps no more than a minute of sound, however long nobody says a word', async () => {
    const app = await begin();
    for (let seconds = 0; seconds < 100; seconds += 1) app.microphones[0].handlers.onSound(new ArrayBuffer(32_000));
    app.lines[0].drop();
    await pass(700);
    app.lines[1].open();
    assert.equal(app.lines[1].heard().length, 60);
  });
});
