import { AudioError, type AudioHandlers, type CallAudio } from '@/lib/call/audio-types';
import { type Line, OPEN, REFUSED, SIGNED_OUT } from '@/lib/line';

/** `starting` until the microphone is open, and `finishing` while the last words are written. */
export type DictationPhase = 'starting' | 'listening' | 'finishing';

export interface DictationState {
  phase: DictationPhase;
  /** Finished, as it goes into the message. */
  text: string;
  /** What comes after it, as far as it is understood now. */
  words: string;
  /** The microphone gives nothing. */
  isDeaf: boolean;
  /** There is no line to the server. What is said meanwhile is kept, and goes there once there is one. */
  isAway: boolean;
}

export interface Dictated {
  text: string;
  /** What the user has to know, such as that some words may be missing. */
  problem: string | null;
}

export interface DictationParts {
  openAudio: (handlers: AudioHandlers) => Promise<CallAudio>;
  openLine: () => Line;
  /** Null when the user is signed out. After the server refused one, it has to be new. */
  getToken: (wasRefused: boolean) => Promise<string | null>;
}

type FromServer =
  | { type: 'ready' }
  /** Every 2 seconds: how much sound has arrived there on this line. */
  | { type: 'beat'; heardBytes: number }
  | { type: 'words'; text: string }
  /** `untilByte` is how much of the sound of this line is in the text by now. */
  | { type: 'text'; text: string; untilByte: number }
  | { type: 'done'; why: 'asked' | 'quiet' | 'long' };

const TRY_FOR_MS = 20_000;
const TRY_EVERY_MS = 700;
const TOKEN_WITHIN_MS = 5_000;
/** The server has to reach Sarvam first. */
const READY_WITHIN_MS = 10_000;
/** The server says something every 2 seconds. */
const DEAD_AFTER_MS = 6_000;
/** A short break is nothing that the user has to know of. */
const AWAY_AFTER_MS = 2_500;
/** Since anything more has arrived there or come back. A minute that was kept takes the server 12 seconds to pass on. */
const FINISH_WITHIN_MS = 15_000;
/** Of lines that had been fine, in a row and without a word in between. Then it is not the network. */
const MOST_BREAKS = 5;
/** A turn has 20 seconds at most, and a line can be gone for 20 more. */
const MOST_KEPT_BYTES = 60 * 32_000;

const AUDIO_PROBLEMS: Record<AudioError['kind'], string> = {
  blocked: 'Dolphin may not use the microphone. Allow it in the settings of your phone.',
  refused: 'Your browser blocks the microphone. Tap the icon beside the address and allow it.',
  unsupported: 'Speaking does not work in this browser. Open Dolphin in Chrome or Safari.',
  missing: 'No microphone was found. Connect one, then try again.',
  outdated: 'This app is too old for that. Update Dolphin to speak your messages.',
  failed: 'The microphone did not start. Close other apps that may be using it, then try again.',
};
const NOTHING = 'Dolphin heard no words. Try again, a little closer to the microphone.';
const LONG = 'That is as much as fits in one go. Tap the microphone to go on.';
const TAKEN = 'Something else needed the microphone. Tap it to go on.';
const ELSEWHERE = 'You began to speak somewhere else, so it ended here.';
const SIGNED_OUT_NOW = 'You are signed out. Sign in again to go on.';
const NOT_NOW = 'Dolphin cannot write down what you say right now. Try again in a moment, or type.';
const BROKEN = 'The connection broke, so your last words may be missing.';

/** The one that has the microphone. */
let current: DictationSession | null = null;

/** For a call, which needs the microphone. What was said until now is still written down. */
export function stopDictation(): void {
  current?.finish();
}

/** Puts one text behind another, with the space that a person would type. */
export function joined(before: string, next: string): string {
  const text = next.trim();
  if (!before.trim()) return text;
  return text && !/\s$/.test(before) ? `${before} ${text}` : before + text;
}

/**
 * Writes down what the user says, without any screen. It listens, sends the sound to the server while it is spoken, and
 * gets the words back. Sound is kept until it is text, so a line that breaks costs no words, and none comes twice.
 */
export class DictationSession {
  private state: DictationState | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly endListeners = new Set<(dictated: Dictated) => void>();
  private readonly parts: DictationParts;
  private audio: CallAudio | null = null;
  private line: Line | null = null;
  /** Counts how often it was begun, so that nothing of the last time gets into this one. */
  private run = 0;
  private token: string | null = null;
  private wasRefused = false;
  /** What was said and is no text yet, with where each piece ends in all that was said. */
  private kept: { sound: ArrayBuffer; endsAt: number }[] = [];
  private spokenBytes = 0;
  /** Where in all that was said the sound of this line begins. */
  private lineStart = 0;
  private heardBytes = 0;
  /** Null while there is a line. */
  private lostAt: number | null = null;
  private triedAt = 0;
  private breaks = 0;
  /** Why it was finished, when it was not the user. */
  private note: string | null = null;
  private again: ReturnType<typeof setTimeout> | undefined;
  private away: ReturnType<typeof setTimeout> | undefined;
  private late: ReturnType<typeof setTimeout> | undefined;

  constructor(parts: DictationParts) {
    this.parts = parts;
  }

  /** Null while nobody dictates. */
  getState = (): DictationState | null => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Called once for each time that was not cancelled, with all that was understood. */
  whenOver = (listener: (dictated: Dictated) => void): (() => void) => {
    this.endListeners.add(listener);
    return () => this.endListeners.delete(listener);
  };

  /** How loud the user is right now, from 0 to 1. */
  level = (): number => this.audio?.levels().user ?? 0;

  /** Call it right after a tap, because browsers let a page listen only then. */
  start = async (): Promise<void> => {
    if (this.state) return;
    current?.finish();
    current = this;
    this.run += 1;
    const { run } = this;
    this.token = this.note = null;
    this.wasRefused = false;
    this.kept = [];
    this.spokenBytes = this.breaks = 0;
    this.state = { phase: 'starting', text: '', words: '', isDeaf: false, isAway: false };
    this.set({});

    try {
      const audio = await this.parts.openAudio({
        onSound: (sound) => this.isOn(run) && this.takeSound(sound),
        onTaken: () => this.isOn(run) && this.finish(TAKEN),
        onDeaf: (isDeaf) => this.isOn(run) && this.set({ isDeaf }),
      });
      if (!this.isOn(run)) return audio.close();
      this.audio = audio;
      this.set({ phase: 'listening' });
    } catch (error) {
      if (this.isOn(run)) this.end(AUDIO_PROBLEMS[error instanceof AudioError ? error.kind : 'failed']);
      return;
    }
    this.missLine();
    await this.connect(run);
  };

  /** The user has said everything. The microphone goes off at once, and the last words come a moment later. */
  finish = (note: string | null = null): void => {
    if (!this.state || this.state.phase === 'finishing') return;
    // The microphone is not open yet, so nothing was said.
    if (this.state.phase === 'starting') return this.end(note);
    this.note = note;
    this.closeAudio();
    this.set({ phase: 'finishing', isDeaf: false });
    this.waitForEnd();
    if (this.line?.readyState === OPEN) this.line.send(JSON.stringify({ type: 'end' }));
  };

  /** Forgets all of it. */
  cancel = (): void => {
    if (this.state) this.close();
  };

  private isOn(run: number): boolean {
    return this.run === run && this.state !== null;
  }

  private takeSound(sound: ArrayBuffer): void {
    if (this.state?.phase === 'finishing') return;
    this.spokenBytes += sound.byteLength;
    this.kept.push({ sound, endsAt: this.spokenBytes });
    while (this.spokenBytes - this.keptFrom() > MOST_KEPT_BYTES) this.kept.shift();
    if (this.line?.readyState === OPEN) this.line.send(sound);
  }

  /** Where the first piece that is kept begins. */
  private keptFrom(): number {
    const [first] = this.kept;
    return first ? first.endsAt - first.sound.byteLength : this.spokenBytes;
  }

  private async askForToken(): Promise<string | null | undefined> {
    const late = new Promise<undefined>((resolve) => setTimeout(resolve, TOKEN_WITHIN_MS));
    return Promise.race([this.parts.getToken(this.wasRefused), late]).catch(() => undefined);
  }

  private async connect(run: number): Promise<void> {
    this.triedAt = Date.now();
    const token = this.token ?? (await this.askForToken());
    if (!this.isOn(run)) return;
    if (token === null) return this.end(SIGNED_OUT_NOW);
    if (token === undefined) return this.connectLater(run);
    this.token = token;

    const line = this.parts.openLine();
    line.binaryType = 'arraybuffer';
    this.line = line;
    let wasReady = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const lose = (code?: number, reason?: string) => {
      clearTimeout(quiet);
      if (this.line !== line) return;
      this.line = null;
      line.close();
      if (this.isOn(run)) this.goOnAfter(run, wasReady, code, reason);
    };
    const expect = (ms: number) => {
      clearTimeout(quiet);
      quiet = setTimeout(lose, ms);
    };
    expect(READY_WITHIN_MS);
    line.onopen = () => {
      if (this.line !== line) return;
      line.send(JSON.stringify({ type: 'start', token }));
      this.lineStart = this.keptFrom();
      this.heardBytes = 0;
      for (const { sound } of this.kept) line.send(sound);
      if (this.state?.phase === 'finishing') line.send(JSON.stringify({ type: 'end' }));
    };
    line.onclose = ({ code, reason }) => lose(code, reason);
    line.onmessage = ({ data }) => {
      if (this.line !== line || typeof data !== 'string') return;
      const message = JSON.parse(data) as FromServer;
      wasReady ||= message.type === 'ready';
      // The server beats also while it cannot reach Sarvam.
      if (wasReady) expect(DEAD_AFTER_MS);
      this.handle(message);
      if (this.line !== line) clearTimeout(quiet);
    };
  }

  private goOnAfter(run: number, wasReady: boolean, code?: number, reason?: string): void {
    if (code === SIGNED_OUT) {
      // The clock of the device can be wrong, and then the app takes an old token for a good one.
      if (this.wasRefused) return this.end(SIGNED_OUT_NOW);
      this.wasRefused = true;
      this.token = null;
      return void this.connect(run);
    }
    if (code === REFUSED) return this.end(reason === 'elsewhere' ? ELSEWHERE : NOT_NOW);
    // Without a network each try fails at once. How long that may go on is up to `connectLater`.
    if (wasReady) this.breaks += 1;
    if (this.breaks > MOST_BREAKS) return this.end(NOT_NOW);
    this.missLine();
    this.connectLater(run);
  }

  private missLine(): void {
    this.lostAt ??= Date.now();
    this.away ??= setTimeout(() => this.set({ isAway: true }), AWAY_AFTER_MS);
  }

  private haveLine(): void {
    clearTimeout(this.away);
    this.away = undefined;
    this.lostAt = null;
    this.wasRefused = false;
    this.waitForEnd();
    this.set({ isAway: false });
  }

  /** At once when the last try was a while ago. */
  private connectLater(run: number): void {
    if (Date.now() - (this.lostAt ?? 0) > TRY_FOR_MS) return this.end(this.spokenBytes > 0 ? BROKEN : NOT_NOW);
    this.again = setTimeout(
      () => {
        if (this.isOn(run)) void this.connect(run);
      },
      Math.max(0, this.triedAt + TRY_EVERY_MS - Date.now()),
    );
  }

  private handle(message: FromServer): void {
    if (!this.state) return;
    switch (message.type) {
      case 'ready':
        return this.haveLine();
      case 'beat':
        // On a slow network the sound needs longer than the words did.
        if (message.heardBytes > this.heardBytes) this.waitForEnd();
        this.heardBytes = message.heardBytes;
        return;
      case 'words':
        return this.set({ words: message.text });
      case 'text': {
        const until = this.lineStart + message.untilByte;
        this.kept = this.kept.filter(({ endsAt }) => endsAt > until);
        this.breaks = 0;
        this.waitForEnd();
        return this.set({ text: joined(this.state.text, message.text), words: '' });
      }
      case 'done': {
        const isEmpty = !joined(this.state.text, this.state.words);
        return this.end(this.note ?? (isEmpty ? NOTHING : message.why === 'long' ? LONG : null));
      }
    }
  }

  /** Gives up on the last words when nothing comes of them any more. */
  private waitForEnd(): void {
    if (this.state?.phase !== 'finishing') return;
    clearTimeout(this.late);
    this.late = setTimeout(() => {
      // Without a line nothing can come, and `connectLater` gives up by itself.
      if (this.lostAt === null) this.end(BROKEN);
    }, FINISH_WITHIN_MS);
  }

  private end(problem: string | null): void {
    if (!this.state) return;
    const { text, words } = this.state;
    this.close();
    for (const listener of this.endListeners) listener({ text: joined(text, words), problem });
  }

  private close(): void {
    for (const timer of [this.again, this.away, this.late]) clearTimeout(timer);
    this.away = undefined;
    this.lostAt = null;
    this.closeAudio();
    const { line } = this;
    this.line = null;
    line?.close();
    this.kept = [];
    this.state = null;
    if (current === this) current = null;
    for (const listener of this.listeners) listener();
  }

  private closeAudio(): void {
    this.audio?.close();
    this.audio = null;
  }

  private set(change: Partial<DictationState>): void {
    if (!this.state) return;
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}
