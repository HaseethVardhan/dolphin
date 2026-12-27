import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { type AudioError, type CallAudio, VOICE_RATE } from '@/lib/call/audio-types';
import { openCallAudio } from '@/lib/call/audio.web';
import { hearsItself } from '@/lib/call/echo';

const ANDROID = 'Mozilla/5.0 (Linux; Android 13; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36';
const INSTAGRAM = `${ANDROID} Instagram 400.0.0.0`;

class FakeTrack extends EventTarget {
  isStopped = false;
  constructor(private readonly ways: (boolean | string)[]) {
    super();
  }
  stop() {
    this.isStopped = true;
  }
  getSettings = () => ({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
  getCapabilities = () => ({ echoCancellation: this.ways });
  end() {
    this.dispatchEvent(new Event('ended'));
  }
}

class FakeNode {
  gain = { cancelScheduledValues() {}, setTargetAtTime() {} };
  buffer: { duration: number } | null = null;
  port: { onmessage: ((event: { data: unknown }) => void) | null } = { onmessage: null };
  fftSize = 0;
  startsAt = -1;
  isStopped = false;
  connect = <Next>(next: Next) => next;
  disconnect() {}
  start(at = 0) {
    this.startsAt = at;
  }
  stop() {
    this.isStopped = true;
  }
  getFloatTimeDomainData() {}
}

class FakeContext extends EventTarget {
  state = 'suspended';
  sampleRate = 48_000;
  currentTime = 1;
  destination = {};
  resumes = 0;
  played: FakeNode[] = [];
  audioWorklet = { addModule: async () => {} };
  createAnalyser = () => new FakeNode();
  createGain = () => new FakeNode();
  createMediaStreamSource = () => new FakeNode();
  createBuffer = (_channels: number, length: number, rate: number) => ({ duration: length / rate, copyToChannel() {} });
  createBufferSource() {
    const node = new FakeNode();
    this.played.push(node);
    return node;
  }
  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
  async resume() {
    this.resumes += 1;
    if (this.state !== 'running') this.become('running');
  }
  async suspend() {
    this.become('suspended');
  }
  async close() {
    this.state = 'closed';
  }
}

const settle = async () => {
  for (let turns = 0; turns < 20; turns += 1) await Promise.resolve();
};
const voiceOf = (seconds: number) => new ArrayBuffer(VOICE_RATE * 2 * seconds);
const kindOf = (wanted: AudioError['kind']) => (error: AudioError) => error.kind === wanted;

/** The parts of a browser that a call needs. */
function setUp({ userAgent = MAC, ways = [true, false, 'all'] as (boolean | string)[], error = '' } = {}) {
  const contexts: FakeContext[] = [];
  const tracks: FakeTrack[] = [];
  const listeners = new Map<string, () => void>();
  const browser = { error, answer: Promise.resolve() };
  let microphone: FakeNode | null = null;
  const mediaDevices = {
    getUserMedia: async () => {
      await browser.answer;
      if (browser.error) throw Object.assign(new Error(browser.error), { name: browser.error });
      const track = new FakeTrack(ways);
      tracks.push(track);
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    },
  };
  const globals = {
    navigator: { userAgent, mediaDevices },
    AudioContext: class extends FakeContext {
      constructor() {
        super();
        contexts.push(this);
      }
    },
    AudioWorkletNode: class extends FakeNode {
      constructor() {
        super();
        microphone = this;
      }
    },
    document: {
      visibilityState: 'visible',
      addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
      removeEventListener: (name: string) => listeners.delete(name),
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  const log: string[] = [];
  const open = (): Promise<CallAudio> =>
    openCallAudio({
      onSound: () => log.push('sound'),
      onTaken: () => log.push('taken'),
      onDeaf: (isDeaf) => log.push(isDeaf ? 'deaf' : 'hears'),
    });
  return {
    open,
    log,
    tracks,
    contexts,
    browser,
    globals,
    listeners,
    speak: (isSilent = false) => microphone?.port.onmessage?.({ data: { sound: new ArrayBuffer(2), isSilent } }),
  };
}

describe('openCallAudio in a browser', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));
  afterEach(() => mock.timers.reset());

  it('gives the sound on, also while Dolphin speaks', async () => {
    const { open, speak, log } = setUp();
    const audio = await open();
    audio.play(voiceOf(2));
    speak();
    assert.deepEqual(log, ['sound']);
    assert.equal(audio.takesTurns, false);
    assert.deepEqual(audio.settings, {
      device: 'web',
      rate: 48_000,
      cancelsEcho: true,
      suppressesNoise: true,
      controlsGain: true,
    });
  });

  it('rests the microphone while Dolphin speaks where nothing takes its voice out', async () => {
    const { open, speak, log, contexts } = setUp({ userAgent: ANDROID, ways: [true, false] });
    const audio = await open();
    assert.equal(audio.takesTurns, true);
    speak();
    audio.play(voiceOf(2));
    speak();
    assert.equal(log.length, 1);
    contexts[0].currentTime += 2.5;
    speak();
    assert.equal(log.length, 2);
    // A tap makes Dolphin forget the rest.
    audio.play(voiceOf(2));
    audio.drop();
    speak();
    assert.equal(log.length, 3);
  });

  it('opens another microphone when a headset is unplugged, and gives up when there is none', async () => {
    const { open, tracks, log, browser, speak } = setUp();
    await open();
    mock.timers.tick(5_000);
    tracks[0].end();
    await settle();
    assert.equal(tracks.length, 2);
    speak();
    assert.deepEqual(log, ['sound']);

    mock.timers.tick(5_000);
    browser.error = 'NotAllowedError';
    tracks[1].end();
    await settle();
    assert.deepEqual(log, ['sound', 'taken']);
  });

  it('does not open one again and again that ends at once', async () => {
    const { open, tracks, log } = setUp();
    await open();
    tracks[0].end();
    await settle();
    assert.equal(tracks.length, 1);
    assert.deepEqual(log, ['taken']);
  });

  it('notices that nothing comes, and opens the microphone again after a tap', async () => {
    const { open, speak, log, tracks } = setUp();
    const audio = await open();
    mock.timers.tick(4_000);
    speak();
    mock.timers.tick(4_000);
    speak(true);
    assert.deepEqual(log, ['sound', 'sound']);
    mock.timers.tick(2_000);
    assert.equal(log.at(-1), 'deaf');
    await audio.listenAgain();
    assert.ok(tracks[0].isStopped);
    speak();
    assert.deepEqual(log.slice(-2), ['hears', 'sound']);
  });

  it('does not take a user who is still asked for a microphone that is broken', async () => {
    const { open, browser, log } = setUp();
    let allow = () => {};
    browser.answer = new Promise((resolve) => (allow = resolve));
    const opening = open();
    await settle();
    mock.timers.tick(20_000);
    assert.deepEqual(log, []);
    allow();
    await opening;
    mock.timers.tick(5_000);
    assert.deepEqual(log, []);
    mock.timers.tick(1_000);
    assert.deepEqual(log, ['deaf']);
  });

  it('starts the sound again after the phone has stopped it', async () => {
    const { open, contexts, listeners, globals } = setUp();
    const audio = await open();
    contexts[1].become('interrupted');
    await settle();
    assert.equal(contexts[1].state, 'running');

    globals.document.visibilityState = 'hidden';
    for (const context of contexts) context.become('interrupted');
    globals.document.visibilityState = 'visible';
    listeners.get('visibilitychange')?.();
    assert.deepEqual(contexts.map(({ state }) => state), ['running', 'running']);

    // Dolphin is quiet on purpose here.
    audio.hold();
    mock.timers.tick(50);
    await settle();
    assert.equal(contexts[0].state, 'suspended');
    audio.goOn();
    assert.equal(contexts[0].state, 'running');
  });

  it('plays the chime at once, and does not make Dolphin wait for it', async () => {
    const { open, contexts } = setUp();
    const audio = await open();
    audio.chime(voiceOf(0.42));
    audio.play(voiceOf(0.5));
    audio.play(voiceOf(0.5));
    const [chime, first, second] = contexts[0].played;
    assert.equal(chime.startsAt, 0);
    assert.ok(Math.abs(first.startsAt - 1.06) < 1e-9);
    assert.ok(Math.abs(second.startsAt - 1.56) < 1e-9);
  });

  it('lets go of the microphone', async () => {
    const { open, tracks, contexts, listeners } = setUp();
    const audio = await open();
    audio.close();
    assert.ok(tracks[0].isStopped);
    assert.deepEqual(contexts.map(({ state }) => state), ['closed', 'closed']);
    assert.equal(listeners.size, 0);
  });

  it('says what is wrong in a way that can help', async () => {
    await assert.rejects(setUp({ error: 'NotAllowedError' }).open(), kindOf('refused'));
    await assert.rejects(setUp({ error: 'NotFoundError' }).open(), kindOf('missing'));
    await assert.rejects(setUp({ error: 'NotReadableError' }).open(), kindOf('failed'));
    await assert.rejects(setUp({ error: 'NotAllowedError', userAgent: INSTAGRAM }).open(), kindOf('unsupported'));
    const old = setUp();
    Object.assign(old.globals.navigator, { mediaDevices: undefined });
    await assert.rejects(old.open(), kindOf('unsupported'));
  });
});

describe('hearsItself', () => {
  const trackWith = (ways: (boolean | string)[] | undefined, echoCancellation: boolean | undefined = true) => ({
    getSettings: () => ({ echoCancellation }),
    getCapabilities: () => ({ echoCancellation: ways }),
  });

  it('is sure only of Chrome on Android that says it cannot, and of a browser that did not do it', () => {
    assert.equal(hearsItself(trackWith([true, false]), ANDROID), true);
    assert.equal(hearsItself(trackWith([true, false, 'all']), ANDROID), false);
    // Before that version it does not say, and on a computer Chrome does it by itself.
    assert.equal(hearsItself(trackWith([true, false]), ANDROID.replace('148', '140')), false);
    assert.equal(hearsItself(trackWith([true, false, 'remote-only']), MAC), false);
    assert.equal(hearsItself(trackWith(undefined), ANDROID), false);
    assert.equal(hearsItself({ getSettings: () => ({}) }, 'Firefox'), false);
    assert.equal(hearsItself(trackWith([true, false], false), MAC), true);
  });
});
