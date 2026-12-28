/** What comes from the microphone, and what the server hears. */
export const MIC_RATE = 16_000;
/** What Dolphin's voice comes in. */
export const VOICE_RATE = 24_000;
/** Short enough to be on its way at once, and long enough not to be a flood. */
export const MIC_CHUNK = MIC_RATE / 25;

export interface AudioHandlers {
  /** Mono sound from the microphone, 16 bit, a few hundredths of a second at a time. */
  onSound: (sound: ArrayBuffer) => void;
  /** Something else took the microphone for good, such as a phone call. */
  onTaken: () => void;
  /** Nothing comes from the microphone, not even the sound of a quiet room, or it does again. */
  onDeaf: (isDeaf: boolean) => void;
}

/** What the sound is for: to talk with Dolphin, also while another app is in front, or to speak a message. */
export type AudioUse = 'call' | 'dictation';

/** What the device says of its microphone. Null where it does not say. */
export interface MicrophoneSettings {
  device: string;
  /** What the sound comes in before it is ours. */
  rate: number | null;
  cancelsEcho: boolean | null;
  suppressesNoise: boolean | null;
  controlsGain: boolean | null;
}

/** The microphone and the loudspeaker of a call. The device takes Dolphin's voice out of what it hears. */
export interface CallAudio {
  /** Where the device cannot do that, the microphone rests while Dolphin speaks, and only a tap cuts in. */
  readonly takesTurns: boolean;
  readonly settings: MicrophoneSettings;
  /** Plays mono sound, 16 bit, after everything before it. */
  play: (sound: ArrayBuffer) => void;
  /** Plays a short sound at once, over whatever there is. */
  chime: (sound: ArrayBuffer) => void;
  /** Quiet for now, and later on from there. */
  hold: () => void;
  goOn: () => void;
  /** Forgets what is not played yet. */
  drop: () => void;
  /** How loud each side is right now, from 0 to 1. */
  levels: () => { user: number; dolphin: number };
  /** Opens the microphone again. Call it right after a tap, or an iPhone says no. */
  listenAgain: () => Promise<void>;
  close: () => void;
}

/**
 * `blocked`: by the settings of the phone. `refused`: by the browser. `unsupported`: this browser cannot do it, whoever
 * allows it. `outdated`: this build of the app has nothing to make a call with.
 */
export type AudioProblem = 'blocked' | 'refused' | 'unsupported' | 'missing' | 'failed' | 'outdated';

export class AudioError extends Error {
  readonly kind: AudioProblem;

  constructor(kind: AudioProblem, cause?: unknown) {
    super(`The microphone is ${kind}`, { cause });
    this.kind = kind;
  }
}

/** From a whisper to a loud voice, as 0 to 1. */
export function loudness(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const decibels = 10 * Math.log10(sum / Math.max(1, samples.length) + 1e-10);
  return Math.min(1, Math.max(0, (decibels + 52) / 36));
}

export function toFloats(sound: ArrayBuffer): Float32Array<ArrayBuffer> {
  const samples = new Int16Array(sound, 0, Math.floor(sound.byteLength / 2));
  return Float32Array.from(samples, (sample) => sample / 32_768);
}

export function toInts(samples: Float32Array): ArrayBuffer {
  return Int16Array.from(samples, (sample) => Math.max(-1, Math.min(1, sample)) * 32_767).buffer;
}

/** The same sound as a file. */
export function toWav(sound: Uint8Array, rate: number): Uint8Array<ArrayBuffer> {
  const file = new Uint8Array(44 + sound.length);
  const head = new DataView(file.buffer);
  const write = (at: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) head.setUint8(at + index, text.charCodeAt(index));
  };
  write(0, 'RIFF');
  head.setUint32(4, 36 + sound.length, true);
  write(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, rate, true);
  head.setUint32(28, rate * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  write(36, 'data');
  head.setUint32(40, sound.length, true);
  file.set(sound, 44);
  return file;
}

/** Brings a sound to another rate. Good enough for a voice. */
export function toRate(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return samples;
  const step = from / to;
  return Float32Array.from({ length: Math.floor(samples.length / step) }, (_, index) => {
    const start = Math.floor(index * step);
    const end = Math.max(start + 1, Math.floor((index + 1) * step));
    let sum = 0;
    for (let at = start; at < end; at += 1) sum += samples[at];
    return sum / (end - start);
  });
}

const CHIMES = { start: [587.33, 880], end: [880, 587.33] };

/** Two soft notes, up when Dolphin picks up and down when the call is over. */
export function chime(kind: keyof typeof CHIMES): ArrayBuffer {
  const samples = new Float32Array(VOICE_RATE * 0.42);
  CHIMES[kind].forEach((pitch, index) => {
    const start = Math.round(index * 0.13 * VOICE_RATE);
    for (let at = start; at < samples.length; at += 1) {
      const seconds = (at - start) / VOICE_RATE;
      const shape = Math.min(1, seconds / 0.012) * Math.exp(-seconds * 13);
      samples[at] += Math.sin(2 * Math.PI * pitch * seconds) * shape * 0.14;
    }
  });
  return toInts(samples);
}
