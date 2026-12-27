import { type AudioHandlers, AudioError, type CallAudio, chime } from '@/lib/call/audio-types';
import type { Message } from '@/lib/message';

/** `connecting` until Dolphin picks up. `ended` stays for a moment, or until a problem has been read. */
export type CallPhase =
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'reconnecting'
  | 'ended';

export interface CallState {
  phase: CallPhase;
  isMuted: boolean;
  /** When Dolphin picked up. */
  startedAt: number | null;
  problem: Message | null;
}

/** The part of a WebSocket that a call needs. */
export type Line = Pick<
  WebSocket,
  'send' | 'close' | 'onopen' | 'onmessage' | 'onclose' | 'readyState' | 'binaryType'
> & { bufferedAmount?: number };

export interface CallVoice {
  voice: string;
  pace: string;
}

export interface CallParts {
  openAudio: (handlers: AudioHandlers) => Promise<CallAudio>;
  openLine: () => Line;
  /** Null when the user is signed out. After the server refused one, it has to be new. */
  getToken: (wasRefused: boolean) => Promise<string | null>;
  createId: () => string;
  /** How Dolphin sounds. */
  getVoice: () => CallVoice;
  /** Dolphin wrote something into the chat, or the call itself is there now. */
  onChatChange: () => void;
}

type FromServer =
  | { type: 'state'; state: 'listening' | 'thinking' | 'speaking' }
  | { type: 'hold' | 'goOn' | 'drop' | 'chat' }
  /** Without `isSaved` the chat gets the call later, and the server closes the line then. */
  | { type: 'ended'; reason: string; seconds: number; isSaved?: boolean };

const OPEN = 1;
const REFUSED = 4000;
const SIGNED_OUT = 4001;
/** The server keeps the line open a little longer than this. */
const TRY_FOR_MS = 18_000;
const TRY_EVERY_MS = 700;
/** A server that has not picked up by then is not there. */
const PICKS_UP_WITHIN_MS = 8_000;
/** On a slow network it is better to lose some words than to be heard seconds late. */
const MOST_WAITING_BYTES = 48_000;
/** To save the call. The user does not wait for it. */
const ENDS_WITHIN_MS = 4_000;
const SHOW_END_MS = 900;
const END_CHIME_MS = 420;

const AUDIO_PROBLEMS: Record<AudioError['kind'], Message> = {
  blocked: {
    title: 'Dolphin cannot hear you',
    advice: 'Allow the microphone for Dolphin in your settings, then call again.',
  },
  missing: { title: 'No microphone was found', advice: 'Connect one, then call again.' },
  outdated: { title: 'This app is too old for calls', advice: 'Update Dolphin, then call again.' },
  failed: {
    title: 'The microphone did not start',
    advice: 'Close other apps that may be using it, then call again.',
  },
};
const LOST: Message = {
  title: 'The call was cut off',
  advice: 'Check your connection, then call again. Dolphin remembers what you said.',
};
const NOT_REACHED: Message = {
  title: 'Dolphin could not be reached',
  advice: 'Check your connection, then call again.',
};
const PROBLEMS: Record<string, Message> = {
  limit: {
    title: 'That was all the talking for today',
    advice: 'You can call again tomorrow. The chat is always open.',
  },
  tooLong: { title: 'That was a whole hour', advice: 'A call ends then. You can call again right away.' },
  unavailable: {
    title: 'Dolphin cannot take calls right now',
    advice: 'Try again in a moment, or write in the chat.',
  },
  trouble: { title: 'The call broke off', advice: 'Try again in a moment, or write in the chat.' },
  signedOut: { title: 'You are signed out', advice: 'Sign in again to call Dolphin.' },
};

/**
 * One voice call at a time, without any screen. Dolphin's side of it, such as who may speak, is all on the
 * server: this plays what comes, sends what the microphone hears, and calls again when the line breaks.
 */
export class CallSession {
  private state: CallState | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly parts: CallParts;
  private audio: CallAudio | null = null;
  /** Of the last call, which still plays its end. */
  private lastAudio: CallAudio | null = null;
  private line: Line | null = null;
  private callId = '';
  private lostAt: number | null = null;
  /** What the call began with, or was told since. */
  private voice = '';
  private wasRefused = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastAudioTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(parts: CallParts) {
    this.parts = parts;
  }

  /** Null while there is no call. */
  getState = (): CallState | null => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  levels = (): { user: number; dolphin: number } => {
    if (!this.audio || !this.state) return { user: 0, dolphin: 0 };
    const { user, dolphin } = this.audio.levels();
    return { user: this.state.isMuted ? 0 : user, dolphin };
  };

  /** Call it right after a tap, because browsers let a page make sound only then. */
  start = async (): Promise<void> => {
    if (this.state && this.state.phase !== 'ended') return;
    clearTimeout(this.timer);
    // Later it would turn off the sound of this call too.
    this.closeLastAudio();
    const callId = this.parts.createId();
    this.callId = callId;
    this.wasRefused = false;
    this.state = {
      phase: 'connecting',
      isMuted: false,
      startedAt: null,
      problem: null,
    };
    this.set({});
    this.lostAt = Date.now();

    try {
      // First, so that Dolphin does not speak while the user is still asked for the microphone.
      const audio = await this.parts.openAudio({
        onSound: this.sendSound,
        onTaken: () => this.callId === callId && this.hangUp(),
      });
      if (!this.isOn(callId)) return audio.close();
      this.audio = audio;
    } catch (error) {
      const kind = error instanceof AudioError ? error.kind : 'failed';
      if (this.isOn(callId)) this.finish(AUDIO_PROBLEMS[kind]);
      return;
    }
    // The time that the user took to allow it does not count.
    this.lostAt = Date.now();
    await this.connect(callId);
  };

  hangUp = (): void => {
    if (!this.state || this.state.phase === 'ended') return;
    const { line } = this;
    const isHeard = line?.readyState === OPEN;
    this.tell({ type: 'end' });
    // To the user it is over at once. The chat has the call only when the server says so.
    if (line && isHeard) this.line = null;
    this.finish(null, !isHeard);
    if (line && isHeard) this.waitForEnd(line);
  };

  setMuted = (isMuted: boolean): void => {
    if (!this.state) return;
    this.set({ isMuted });
    this.tell({ type: 'mute', isMuted });
  };

  /** Dolphin goes on in the voice that the user has picked by now. */
  changeVoice = (): void => {
    // Before Dolphin picks up nobody listens, so it is told then.
    if (this.lostAt !== null) return;
    const voice = this.parts.getVoice();
    this.voice = JSON.stringify(voice);
    this.tell({ type: 'voice', ...voice });
  };

  /** For when speaking is not enough, or not possible. */
  cutIn = (): void => {
    if (this.state?.phase === 'speaking') this.tell({ type: 'cutIn' });
  };

  /** Puts away what is left of a call that is over. */
  dismiss = (): void => {
    if (this.state?.phase !== 'ended') return;
    clearTimeout(this.timer);
    this.state = null;
    for (const listener of this.listeners) listener();
  };

  private waitForEnd(line: Line): void {
    const end = () => {
      clearTimeout(patience);
      line.onmessage = line.onclose = null;
      line.close();
      this.parts.onChatChange();
    };
    const patience = setTimeout(end, ENDS_WITHIN_MS);
    line.onclose = end;
    line.onmessage = ({ data }) => {
      if (typeof data !== 'string') return;
      const message = JSON.parse(data) as FromServer;
      if (message.type !== 'ended') return;
      if (message.isSaved === false) clearTimeout(patience);
      else end();
    };
  }

  private isOn(callId: string): boolean {
    return this.callId === callId && this.state !== null && this.state.phase !== 'ended';
  }

  private async connect(callId: string): Promise<void> {
    const token = await this.parts.getToken(this.wasRefused).catch(() => undefined);
    if (!this.isOn(callId)) return;
    if (token === null) return this.finish(PROBLEMS.signedOut);
    if (token === undefined) return this.connectLater(callId);

    const line = this.parts.openLine();
    line.binaryType = 'arraybuffer';
    this.line = line;
    let isLost = false;
    const lose = (code?: number, reason?: string) => {
      clearTimeout(patience);
      if (isLost || this.line !== line) return;
      isLost = true;
      this.line = null;
      if (!this.isOn(callId)) return;
      if (code === SIGNED_OUT) {
        // The clock of the device can be wrong, and then the app takes an old token for a good one.
        if (this.wasRefused) return this.finish(PROBLEMS.signedOut);
        this.wasRefused = true;
        return void this.connect(callId);
      }
      // It ended while we were away.
      if (code === REFUSED && reason === 'over') return this.finish(null);
      if (code === REFUSED) return this.finish(PROBLEMS[reason ?? ''] ?? PROBLEMS.unavailable);
      this.audio?.drop();
      this.lostAt ??= Date.now();
      if (this.wasPickedUp()) this.set({ phase: 'reconnecting' });
      this.connectLater(callId);
    };
    const patience = setTimeout(() => {
      line.close();
      lose();
    }, PICKS_UP_WITHIN_MS);
    line.onopen = () => {
      const voice = this.parts.getVoice();
      if (!this.wasPickedUp()) this.voice = JSON.stringify(voice);
      line.send(JSON.stringify({ type: 'start', token, callId, ...voice }));
    };
    line.onclose = ({ code, reason }) => lose(code, reason);
    line.onmessage = ({ data }) => {
      if (this.line !== line) return;
      if (typeof data !== 'string') return this.audio?.play(data as ArrayBuffer);
      clearTimeout(patience);
      this.handle(JSON.parse(data) as FromServer);
    };
  }

  private connectLater(callId: string): void {
    if (Date.now() - (this.lostAt ?? 0) > TRY_FOR_MS) {
      return this.finish(this.wasPickedUp() ? LOST : NOT_REACHED);
    }
    this.timer = setTimeout(() => {
      if (this.isOn(callId)) void this.connect(callId);
    }, TRY_EVERY_MS);
  }

  private handle(message: FromServer): void {
    switch (message.type) {
      case 'state':
        this.pickUp();
        return this.set({ phase: message.state });
      case 'hold':
        return this.audio?.hold();
      case 'goOn':
        return this.audio?.goOn();
      case 'drop':
        return this.audio?.drop();
      case 'chat':
        return this.parts.onChatChange();
      case 'ended':
        return this.endAs(PROBLEMS[message.reason] ?? null, message.isSaved !== false);
    }
  }

  private endAs(problem: Message | null, isSaved: boolean): void {
    const { line } = this;
    if (isSaved || !line) return this.finish(problem);
    this.line = null;
    this.finish(problem, false);
    line.onmessage = null;
    line.onclose = () => this.parts.onChatChange();
  }

  private pickUp(): void {
    if (this.lostAt === null) return;
    this.lostAt = null;
    this.wasRefused = false;
    if (this.state?.isMuted) this.tell({ type: 'mute', isMuted: true });
    if (this.voice !== JSON.stringify(this.parts.getVoice())) this.changeVoice();
    if (this.wasPickedUp()) return;
    this.audio?.play(chime('start'));
    this.set({ startedAt: Date.now() });
  }

  private finish(problem: Message | null, isInChat = true): void {
    clearTimeout(this.timer);
    const wasOn = this.wasPickedUp();
    const { audio, line } = this;
    this.audio = null;
    this.line = null;
    line?.close();
    audio?.drop();
    if (wasOn) audio?.play(chime('end'));
    this.lastAudio = audio;
    this.lastAudioTimer = setTimeout(this.closeLastAudio, wasOn ? END_CHIME_MS : 0);
    this.set({ phase: 'ended', problem });
    if (wasOn && isInChat) this.parts.onChatChange();
    if (!problem) this.timer = setTimeout(this.dismiss, wasOn ? SHOW_END_MS : 0);
  }

  private closeLastAudio = (): void => {
    clearTimeout(this.lastAudioTimer);
    this.lastAudio?.close();
    this.lastAudio = null;
  };

  private wasPickedUp(): boolean {
    return this.state !== null && this.state.startedAt !== null;
  }

  private tell(message: object): void {
    if (this.line?.readyState === OPEN) this.line.send(JSON.stringify(message));
  }

  private sendSound = (sound: ArrayBuffer): void => {
    const { line } = this;
    if (!line || line.readyState !== OPEN || this.lostAt !== null || this.state?.isMuted) return;
    if ((line.bufferedAmount ?? 0) < MOST_WAITING_BYTES) line.send(sound);
  };

  private set(change: Partial<CallState>): void {
    if (!this.state) return;
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}
