import { type CallAudio, loudness, toFloats, VOICE_RATE } from '@/lib/call/audio-types';

/** A device that can listen or speak, but not both. */
export interface Radio {
  listen: () => Promise<void>;
  /** Stops listening, and resolves when the sound is over. Rejects or resolves early after `hush`. */
  speak: (sound: Uint8Array) => Promise<void>;
  hush: () => void;
  close: () => void;
}

/** The pieces of a sentence come faster than they are heard, so a short wait makes one out of many. */
const GATHER_MS = 140;
const MOST_GATHERED = VOICE_RATE * 2 * 1.5;
/** Dolphin may go on after a breath. */
const BREATH_MS = 220;

/**
 * Takes turns between the microphone and the loudspeaker, for devices that cannot take Dolphin's voice out
 * of what they hear.
 */
export function createWalkieTalkie(
  radio: Radio,
  { getUserLevel, onProblem }: { getUserLevel: () => number; onProblem: (error: unknown) => void },
): CallAudio {
  let waiting: Uint8Array[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isSpeaking = false;
  let isHeld = false;
  let isClosed = false;
  let spoken = { samples: new Float32Array(), startedAt: 0 };

  const size = () => waiting.reduce((sum, { length }) => sum + length, 0);
  const listenSoon = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!isClosed && !isSpeaking && waiting.length === 0) radio.listen().catch(onProblem);
    }, ms);
  };
  const speak = async () => {
    if (isSpeaking || isHeld || isClosed || waiting.length === 0) return;
    const sound = new Uint8Array(size());
    let at = 0;
    for (const piece of waiting) {
      sound.set(piece, at);
      at += piece.length;
    }
    waiting = [];
    isSpeaking = true;
    spoken = { samples: toFloats(sound.buffer), startedAt: Date.now() };
    await radio.speak(sound).catch(onProblem);
    isSpeaking = false;
    if (waiting.length > 0) void speak();
    else listenSoon(BREATH_MS);
  };

  const play = (sound: ArrayBuffer) => {
    if (isClosed || sound.byteLength === 0) return;
    waiting.push(new Uint8Array(sound));
    if (isSpeaking) return;
    clearTimeout(timer);
    if (size() >= MOST_GATHERED) void speak();
    else timer = setTimeout(() => void speak(), GATHER_MS);
  };

  return {
    takesTurns: true,
    settings: { device: 'expoGo', rate: null, cancelsEcho: false, suppressesNoise: null, controlsGain: null },
    play,
    // Two sounds at once are too much for it.
    chime: play,
    listenAgain: () => radio.listen(),
    hold: () => {
      isHeld = true;
    },
    goOn: () => {
      isHeld = false;
      void speak();
    },
    drop: () => {
      waiting = [];
      isHeld = false;
      if (isSpeaking) radio.hush();
      else listenSoon(0);
    },
    levels: () => {
      if (!isSpeaking) return { user: getUserLevel(), dolphin: 0 };
      const at = Math.floor(((Date.now() - spoken.startedAt) / 1_000) * VOICE_RATE);
      return { user: 0, dolphin: loudness(spoken.samples.subarray(at, at + 1_024)) };
    },
    close: () => {
      isClosed = true;
      waiting = [];
      clearTimeout(timer);
      radio.close();
    },
  };
}
