import { type AudioHandlers, AudioError, type CallAudio, chime } from '@/lib/call/audio-types';
import { RecentSound } from '@/lib/call/recent-sound';
import { CallReport } from '@/lib/call/report';
import type { Message } from '@/lib/message';

/** `connecting` until Dolphin picks up. `ended` stays for a moment, or until a problem has been read. */
export type CallPhase =
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'reconnecting'
  | 'ended';

export interface CallProblem extends Message {
  /** Without it the user can call again right away. */
  next?: 'settings' | 'nothing';
}

export interface CallState {
  phase: CallPhase;
  isMuted: boolean;
  /** The microphone gives nothing. */
  isDeaf: boolean;
  /** Dolphin cannot listen while it speaks. */
  takesTurns: boolean;
  /** When Dolphin picked up. */
  startedAt: number | null;
  problem: CallProblem | null;
}

/** The part of a WebSocket that a call needs. */
export type Line = Pick<
  WebSocket,
  'send' | 'close' | 'onopen' | 'onmessage' | 'onclose' | 'readyState' | 'binaryType'
>;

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
  /** Every 2 seconds: how much sound has arrived there on this line. */
  | { type: 'beat'; heardBytes: number }
  /** Without `isSaved` the chat gets the call later, and the server closes the line then. */
  | { type: 'ended'; reason: string; seconds: number; isSaved?: boolean };

const OPEN = 1;
const REFUSED = 4000;
const SIGNED_OUT = 4001;
/** The server keeps the line open a little longer than this. */
const TRY_FOR_MS = 18_000;
const TRY_EVERY_MS = 700;
/** Renewing it without a network takes longer than the server waits. */
const TOKEN_WITHIN_MS = 5_000;
/** A server that has not picked up by then is not there. */
const PICKS_UP_WITHIN_MS = 8_000;
/** A phone in a lift is not told that its line is dead. It only hears nothing any more, not even a beat. */
const DEAD_AFTER_MS = 6_000;
/** The server beats every 2 seconds. */
const BEAT_OVERDUE_MS = 2_500;
/**
 * On a slow network it is better to lose some words than to be heard seconds late. These are 1.5 seconds, and the 2
 * that go by until the server says again how much it has.
 */
const MOST_WAITING_BYTES = 112_000;
/** To save the call. The user does not wait for it. */
const ENDS_WITHIN_MS = 4_000;
const SHOW_END_MS = 900;
const END_CHIME_MS = 420;

const AUDIO_PROBLEMS: Record<AudioError['kind'], CallProblem> = {
  blocked: {
    title: 'Dolphin cannot hear you',
    advice: 'Allow the microphone for Dolphin in the settings of your phone, then call again.',
    next: 'settings',
  },
  refused: {
    title: 'Your browser blocks the microphone',
    advice: 'Tap the icon beside the address, allow the microphone, then call again.',
  },
  unsupported: {
    title: 'Calls do not work in this browser',
    advice: 'Open Dolphin in Chrome or Safari, and call from there.',
    next: 'nothing',
  },
  missing: { title: 'No microphone was found', advice: 'Connect one, then call again.' },
  outdated: { title: 'This app is too old for calls', advice: 'Update Dolphin, then call again.', next: 'nothing' },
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
const TAKEN: Message = {
  title: 'Something else needed the microphone',
  advice: 'Call again when it is free. Dolphin remembers what you said.',
};
const PROBLEMS: Record<string, CallProblem> = {
  limit: {
    title: 'That was all the talking for today',
    advice: 'You can call again after midnight. The chat is always open.',
    next: 'nothing',
  },
  tooLong: { title: 'That was a whole hour', advice: 'A call ends then. You can call again right away.' },
  paused: { title: 'Dolphin is taking a break', advice: 'It will be back soon. The chat keeps your messages.' },
  elsewhere: {
    title: 'You are on a call on another device',
    advice: 'This one ended, because Dolphin takes one call at a time.',
  },
  unavailable: {
    title: 'Dolphin cannot take calls right now',
    advice: 'Try again in a moment, or write in the chat.',
  },
  trouble: { title: 'The call broke off', advice: 'Try again in a moment, or write in the chat.' },
  signedOut: { title: 'You are signed out', advice: 'Sign in again to call Dolphin.', next: 'nothing' },
};

/** What went to the server on one line, and what it says of that. */
interface Flow {
  sentBytes: number;
  /** With what was left out, because the line could not keep up. */
  spokenBytes: number;
  /** Null until the server has said it once. */
  heardBytes: number | null;
  /** What was said while there was no line. It may take as long as it needs. */
  keptBytes: number;
  /** Dolphin's voice is on its way, and the next beat waits behind it. */
  isReceiving: boolean;
  /** When the server last sent anything, and what the user had said by then. */
  last: { at: number; spokenBytes: number };
}

const newFlow = (): Flow => ({
  sentBytes: 0,
  spokenBytes: 0,
  heardBytes: null,
  keptBytes: 0,
  isReceiving: false,
  last: { at: Date.now(), spokenBytes: 0 },
});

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
  private flow = newFlow();
  /** A server of before the beats can be quiet for long. */
  private hasBeats = false;
  private callId = '';
  /** Good for the whole call, unless the server refuses it. */
  private token: string | null = null;
  private lostAt: number | null = null;
  private triedAt = 0;
  /** Of Dolphin's voice, over all lines of this call. The server says again what is missing. */
  private receivedBytes = 0;
  private readonly recent = new RecentSound();
  /** How much of what was said last has not reached the server, because there was no line. */
  private missingBytes = 0;
  private report = new CallReport();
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
    this.token = null;
    this.wasRefused = false;
    this.receivedBytes = 0;
    this.hasBeats = false;
    this.forgetSound();
    this.report = new CallReport();
    this.state = {
      phase: 'connecting',
      isMuted: false,
      isDeaf: false,
      takesTurns: false,
      startedAt: null,
      problem: null,
    };
    this.set({});
    this.lostAt = Date.now();

    try {
      // First, so that Dolphin does not speak while the user is still asked for the microphone.
      const audio = await this.parts.openAudio({
        onSound: this.takeSound,
        onTaken: () => this.callId === callId && this.leave(TAKEN),
        onDeaf: (isDeaf) => this.isOn(callId) && this.goDeaf(isDeaf),
      });
      if (!this.isOn(callId)) return audio.close();
      this.audio = audio;
      this.set({ takesTurns: audio.takesTurns });
    } catch (error) {
      if (this.isOn(callId)) this.finish(problemOf(error));
      return;
    }
    // The time that the user took to allow it does not count.
    this.lostAt = Date.now();
    await this.connect(callId);
  };

  hangUp = (): void => this.leave(null);

  /** When the microphone gives nothing. Call it right after a tap. */
  listenAgain = async (): Promise<void> => {
    const { audio, callId } = this;
    if (!audio) return;
    try {
      await audio.listenAgain();
      if (this.isOn(callId)) this.set({ takesTurns: audio.takesTurns });
    } catch (error) {
      if (this.isOn(callId)) this.leave(problemOf(error));
    }
  };

  setMuted = (isMuted: boolean): void => {
    if (!this.state) return;
    this.set({ isMuted });
    if (isMuted) this.forgetSound();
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

  private leave(problem: CallProblem | null): void {
    if (!this.state || this.state.phase === 'ended') return;
    const { line } = this;
    const isHeard = line?.readyState === OPEN;
    this.tellReport();
    this.tell({ type: 'end' });
    // To the user it is over at once. The chat has the call only when the server says so.
    if (line && isHeard) this.line = null;
    this.finish(problem, !isHeard);
    if (line && isHeard) this.waitForEnd(line);
  }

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

  private async askForToken(): Promise<string | null | undefined> {
    const late = new Promise<undefined>((resolve) => setTimeout(resolve, TOKEN_WITHIN_MS));
    return Promise.race([this.parts.getToken(this.wasRefused), late]).catch(() => undefined);
  }

  private async connect(callId: string): Promise<void> {
    this.triedAt = Date.now();
    const token = this.token ?? (await this.askForToken());
    if (!this.isOn(callId)) return;
    if (token === null) return this.finish(PROBLEMS.signedOut);
    if (token === undefined) return this.connectLater(callId);
    this.token = token;

    const line = this.parts.openLine();
    line.binaryType = 'arraybuffer';
    this.line = line;
    const flow = newFlow();
    this.flow = flow;
    let isLost = false;
    let dead: ReturnType<typeof setTimeout> | undefined;
    const lose = (code?: number, reason?: string) => {
      clearTimeout(patience);
      clearTimeout(dead);
      if (isLost || this.line !== line) return;
      isLost = true;
      this.line = null;
      if (!this.isOn(callId)) return;
      if (code === SIGNED_OUT) {
        // The clock of the device can be wrong, and then the app takes an old token for a good one.
        if (this.wasRefused) return this.finish(PROBLEMS.signedOut);
        this.wasRefused = true;
        this.token = null;
        return void this.connect(callId);
      }
      // It ended while we were away.
      if (code === REFUSED && reason === 'over') return this.finish(LOST);
      if (code === REFUSED) return this.finish(PROBLEMS[reason ?? ''] ?? PROBLEMS.unavailable);
      this.lostAt ??= Date.now();
      if (this.wasPickedUp()) {
        // What has come of Dolphin's voice is still good. The server says again what has not.
        this.audio?.goOn();
        // A line can be dead for a while before anybody says so.
        const isOverdue = this.hasBeats && Date.now() - flow.last.at > BEAT_OVERDUE_MS;
        if (isOverdue) this.missingBytes += flow.spokenBytes - flow.last.spokenBytes;
        this.report.break();
        this.set({ phase: 'reconnecting' });
      }
      this.connectLater(callId);
    };
    const patience = setTimeout(() => {
      line.close();
      lose();
    }, PICKS_UP_WITHIN_MS);
    const watch = () => {
      clearTimeout(dead);
      if (!this.hasBeats) return;
      dead = setTimeout(() => {
        if (this.line !== line) return;
        line.close();
        lose();
      }, DEAD_AFTER_MS);
    };
    line.onopen = () => {
      const voice = this.parts.getVoice();
      if (!this.wasPickedUp()) this.voice = JSON.stringify(voice);
      const { receivedBytes } = this;
      line.send(JSON.stringify({ type: 'start', token, callId, ...voice, receivedBytes }));
    };
    line.onclose = ({ code, reason }) => lose(code, reason);
    line.onmessage = ({ data }) => {
      if (this.line !== line) return;
      flow.last = { at: Date.now(), spokenBytes: flow.spokenBytes };
      if (typeof data === 'string') {
        clearTimeout(patience);
        this.handle(JSON.parse(data) as FromServer);
      } else {
        flow.isReceiving = true;
        this.receivedBytes += (data as ArrayBuffer).byteLength;
        this.audio?.play(data as ArrayBuffer);
      }
      watch();
    };
  }

  /** At once when the last try was a while ago. */
  private connectLater(callId: string): void {
    if (Date.now() - (this.lostAt ?? 0) > TRY_FOR_MS) {
      return this.finish(this.wasPickedUp() ? LOST : NOT_REACHED);
    }
    this.timer = setTimeout(
      () => {
        if (this.isOn(callId)) void this.connect(callId);
      },
      Math.max(0, this.triedAt + TRY_EVERY_MS - Date.now()),
    );
  }

  private handle(message: FromServer): void {
    // The first time it only counts once Dolphin speaks.
    if (message.type === 'state' || (message.type !== 'ended' && this.wasPickedUp())) this.pickUp();
    switch (message.type) {
      case 'state':
        return this.set({ phase: message.state });
      case 'beat':
        this.hasBeats = true;
        this.flow.heardBytes = message.heardBytes;
        this.flow.isReceiving = false;
        return;
      case 'hold':
        return this.audio?.hold();
      case 'goOn':
        return this.audio?.goOn();
      case 'drop':
        return this.audio?.drop();
      case 'chat':
        return this.parts.onChatChange();
      case 'ended':
        this.tellReport();
        return this.endAs(PROBLEMS[message.reason] ?? null, message.isSaved !== false);
    }
  }

  private endAs(problem: CallProblem | null, isSaved: boolean): void {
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
    this.report.mend();
    if (this.state?.isMuted) this.tell({ type: 'mute', isMuted: true });
    if (this.voice !== JSON.stringify(this.parts.getVoice())) this.changeVoice();
    this.sendMissing();
    if (this.wasPickedUp()) return;
    this.audio?.chime(chime('start'));
    this.set({ startedAt: Date.now() });
  }

  private finish(problem: CallProblem | null, isInChat = true): void {
    clearTimeout(this.timer);
    const wasOn = this.wasPickedUp();
    const { audio, line } = this;
    this.audio = null;
    this.line = null;
    this.forgetSound();
    line?.close();
    audio?.drop();
    if (wasOn) audio?.chime(chime('end'));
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

  private takeSound = (sound: ArrayBuffer): void => {
    if (!this.audio || this.state?.isMuted) return;
    this.report.hear(sound, this.state?.phase === 'speaking');
    this.recent.add(sound);
    if (this.lostAt !== null || this.line?.readyState !== OPEN) {
      // Before Dolphin has picked up nobody is spoken to.
      if (this.wasPickedUp()) this.missingBytes += sound.byteLength;
      return;
    }
    if (!this.isBehind()) return this.sendSound(sound);
    this.flow.spokenBytes += sound.byteLength;
    this.report.leaveOut(sound);
  };

  private isBehind(): boolean {
    const { sentBytes, heardBytes, keptBytes, isReceiving } = this.flow;
    if (heardBytes === null || isReceiving || heardBytes < keptBytes) return false;
    return sentBytes - heardBytes > MOST_WAITING_BYTES;
  }

  private sendMissing(): void {
    for (const sound of this.recent.last(this.missingBytes)) this.sendSound(sound);
    this.flow.keptBytes = this.flow.sentBytes;
    this.missingBytes = 0;
  }

  private sendSound(sound: ArrayBuffer): void {
    this.line?.send(sound);
    this.flow.sentBytes += sound.byteLength;
    this.flow.spokenBytes += sound.byteLength;
  }

  private forgetSound(): void {
    this.recent.clear();
    this.missingBytes = 0;
  }

  private goDeaf(isDeaf: boolean): void {
    if (isDeaf && !this.state?.isMuted) this.report.goDeaf();
    this.set({ isDeaf });
  }

  private tellReport(): void {
    if (this.audio) this.tell(this.report.toMessage(this.audio.settings, this.audio.takesTurns));
  }

  private set(change: Partial<CallState>): void {
    if (!this.state) return;
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}

function problemOf(error: unknown): CallProblem {
  return AUDIO_PROBLEMS[error instanceof AudioError ? error.kind : 'failed'];
}
