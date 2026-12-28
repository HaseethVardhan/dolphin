import type { ModelMessage } from "ai";

import { advance, type AgentEvent, type ReplyProgress, type SpeakingStyle } from "../agent-core/index.ts";
import {
  asksWhetherAnyoneIsThere,
  codeOf,
  endOfQuestion,
  isEcho,
  isFragment,
  isMoreThanListening,
  isSureToCutIn,
  isYes,
  languageToSpeak,
  patienceMs,
  wantsAMoment,
  withoutTaken,
} from "./heard.ts";
import { NearVoice } from "./near-voice.ts";
import { Playback } from "./playback.ts";
import { type Ears, type Heard, type Mouth, SPOKEN_RATE } from "./sarvam.ts";
import { isGoodbye, isHelpdesk, languageOf, type Line, lineFor, SentenceReader, toSpeech } from "./spoken.ts";
import { isWordsOfUser } from "./transcript.ts";
import type { Voice } from "./voices.ts";

export type CallState = "listening" | "thinking" | "speaking";
/** `goodbye`: Dolphin hung up because the user said so. */
export type EndReason = "goodbye" | "silence" | "trouble";

/**
 * What Dolphin does and says. `asked`: something that it wants to do went to the user's screen, or is done right away
 * because they allow it for good. What came of it is told later.
 */
export type Thought = AgentEvent | { type: "asked"; isAgreed: boolean };

/** The app at the other end of the line. */
export interface Phone {
  show: (state: CallState) => void;
  /** 24 kHz, mono, 16 bit. */
  play: (sound: Buffer) => void;
  /** Quiet for now, but keep what is not played yet. */
  hold: () => void;
  goOn: () => void;
  /** Forget what is not played yet. */
  drop: () => void;
  caption: (who: "user" | "dolphin", text: string) => void;
}

export interface Parts {
  phone: Phone;
  openEars: (onHeard: (heard: Heard) => void, onLost: (why: string) => void, onProblem: (problem: string) => void) => Ears;
  openMouth: (
    voice: Voice,
    onSound: (sound: Buffer) => void,
    onSaid: () => void,
    onLost: (why: string) => void,
    onProblem: (problem: string) => void,
  ) => Mouth;
  /** Writes what Dolphin says next. */
  think: (said: ModelMessage[], style: SpeakingStyle, signal: AbortSignal) => AsyncIterable<Thought>;
  /** Something is under way that the user may be waiting for without a word. */
  isBusy: () => boolean;
  /** `said` has changed. */
  onChange: () => void;
  onOver: (reason: EndReason) => void;
  warn: (problem: string) => void;
  /** Also people and a television in the same room. */
  hearsEverybody?: boolean;
  timing?: Partial<typeof TIMING>;
}

const TIMING = {
  /** Sound without words, such as a cough or a door, that keeps Dolphin quiet. */
  noiseMs: 1_500,
  /** The same once the sound is over. The words come within half a second. */
  afterNoiseMs: 700,
  /** Nobody speaks. The first time Dolphin asks, and the second time it hangs up. */
  quietMs: 30_000,
  quietWhileBusyMs: 120_000,
  quietWhileMutedMs: 180_000,
  /** Nobody likes silence on the phone. When the first words take this long, there are some for that. */
  firstWordsMs: 1_300,
  /** And others for a tool that takes this long. */
  slowToolMs: 6_000,
  /** A voice that has something to say, and says nothing for this long, is gone. */
  voiceMs: 6_000,
  /** So are the ears when they hear someone, but no words and no end of it. */
  earsMs: 5_000,
  /** Words that do not change any more are all there is, also when a noise goes on behind them. */
  sameWordsMs: 1_600,
  /** A short pause before Dolphin brings something up by itself. */
  beforeNewsMs: 700,
  /** The app lost its line. Most are back sooner, with what the user has said in between. */
  awayMs: 3_000,
  /** That is waited for once they are back. */
  afterAwayMs: 1_000,
  /** Whoever tries one voice after the other hears the last one. */
  nextVoiceMs: 500,
};
/** An answer such as "yes" comes when the question is nearly over. */
const NEARLY_OVER_MS = 2_500;
/** Who talks for this long gets an answer at the next breath. So does a television. */
const LONGEST_TURN_MS = 45_000;
/** Who goes on after we took their turn for over needs longer pauses, and gets them from then on. */
const LONGER_PAUSE_MS = 300;
const LONGEST_PAUSE_MS = 900;
/** The echo of the last word is over this long after it, with the time that the ears need to say so. */
const ECHO_ENDS_WITHIN_MS = 1_250;
/** Next to a road Dolphin would fall quiet all the time. After so many times for nothing it waits for words. */
const FALSE_ALARMS = 3;
const FALSE_ALARMS_WITHIN_MS = 20_000;
/** How often it takes up again what a noise has cut off, before it waits for the user. */
const GOES_BACK = 2;
/** The words for a silence that goes on. After that there is nothing new to say. */
const FILLERS = 3;
/** These take seconds. The others are done at once. */
const WEB_TOOLS = ["searchWeb", "readWebPages"];
/** How long to wait before a line is opened again, the more often it broke within a minute. After that it stays closed. */
const OPEN_AGAIN_MS = [0, 500, 1_000, 2_000, 4_000];
const BREAKS_WITHIN_MS = 60_000;
/** Sarvam ends a line after half an hour, also in the middle of a word. */
const OLD_EARS_MS = 25 * 60_000;
/** Sound that the ears have not made words of yet: 15 seconds at most, and half a second after the last words. */
const HEARD_BYTES_A_SECOND = 32_000;
const MOST_UNHEARD_BYTES = 15 * HEARD_BYTES_A_SECOND;
const AFTER_WORDS_BYTES = 0.5 * HEARD_BYTES_A_SECOND;
/** Less than this is not missed. */
const HARDLY_ANYTHING_MS = 300;
const ALMOST_ALL = 0.95;

/** A chat starts with the user, and a call with Dolphin. */
const PICKED_UP = "[The call has just connected, and you say hello.]";
const NOISE_CUT_IN =
  "[A noise cut you off, and they said nothing. Go on from where you were, in a few words, without an apology.]";
const LINE_WAS_GONE =
  "[Their line was gone for a moment, and they did not hear the end of what you said. Say that part again, in a few words, and go on.]";
const STOPPED_LOOKING =
  "[You had begun to look something up, and stopped when they spoke. Take it up again, unless they have changed their mind.]";

/** One time that Dolphin has the floor. */
class Turn {
  readonly controller = new AbortController();
  readonly playback = new Playback();
  readonly reader = new SentenceReader();
  progress: ReplyProgress = { steps: [], text: "" };
  /** Everything that went to the voice. */
  words = "";
  /** The part of it that has its sound. */
  sounded = "";
  /** Sentences that the voice has not finished, first the one it is at. */
  waiting: string[] = [];
  /** The sentence that it is at has begun to sound. */
  hasBegun = false;
  isWritten = false;
  isLookingUp = false;
  fillers = 0;
  hangsUp: EndReason | null = null;

  constructor(readonly onFailure: Line) {}

  /** What the user has heard, and `ahead` letters more. */
  heardWords(ahead = 0): string {
    const words = this.hasBegun ? join(this.sounded, this.waiting[0] ?? "") : this.sounded;
    return words.slice(0, Math.round(words.length * this.playback.heardShare()) + ahead);
  }
}

type Floor =
  | { is: "listening" }
  /** Dolphin has the floor, but nothing can be heard yet. */
  | { is: "thinking"; turn: Turn }
  /** `isHeld` while it is quiet because the user makes a sound. */
  | { is: "speaking"; turn: Turn; isHeld: boolean };

type News = { line: Line } | { event: string };
type LineName = "ears" | "voice";
type TimerName = "endOfTurn" | "goOn" | "quiet" | "played" | "silence" | "news" | "stalled" | "newVoice" | LineName;

/**
 * Who has the floor in a call. It goes quiet first when the user makes a sound, and decides after that: words take the
 * floor, and a cough or a "hmm" gives it back. Words that are not final can turn out to be nothing, so only clear ones
 * end what Dolphin says at once. It knows nothing of the network or the database, so it can be tried out without either.
 */
export class Conversation {
  /** All that was said, as the model reads it. What the user cut off ends with "…". */
  readonly said: ModelMessage[];
  private readonly parts: Parts;
  private readonly timing: typeof TIMING;
  private readonly timers = new Map<TimerName, NodeJS.Timeout>();
  private floor: Floor = { is: "listening" };
  private ears: Ears | null = null;
  private earsOpenedAt = 0;
  private mouth: Mouth | null = null;
  private readonly near = new NearVoice();
  /** The newest sound, in case the ears break in the middle of a word. */
  private unheard: Buffer[] = [];
  private unheardBytes = 0;
  /** What the user has said since Dolphin last had the floor. */
  private heard = "";
  /** The words that are not final yet. */
  private hearing = "";
  /** What was taken of them before their end came, which has them once more. */
  private taken = "";
  private isUserTalking = false;
  private turnBeganAt = 0;
  /** What this user needs on top of the usual wait. */
  private extraMs = 0;
  /** They have asked for a moment, so nothing is answered until they go on. */
  private hasAskedForAMoment = false;
  /** Words that were not final have taken the floor. */
  private wasCutOff = false;
  private goneBack = 0;
  /** A search that ended because the user spoke. */
  private hasStoppedLooking = false;
  private falseAlarms: number[] = [];
  /** What the user hears of Dolphin can come back through their microphone. */
  private mayBeEcho = false;
  private lastPlayed = "";
  private spokeUntil = 0;
  private isMuted = false;
  private isAway = false;
  private hasAsked = false;
  private news: News[] = [];
  private lastLine = "";
  private voiceChangedAt = 0;
  private readonly breaks: Record<LineName, number[]> = { ears: [], voice: [] };
  private isOver = false;
  /** For the log. */
  private readonly counts = {
    answers: 0,
    cutIns: 0,
    cutInsForNothing: 0,
    pauses: 0,
    pausesForNothing: 0,
    echoes: 0,
    nothingHeard: 0,
    wentOn: 0,
    timesAway: 0,
    earsLost: 0,
    voiceLost: 0,
  };
  private heardAt = 0;
  private readonly waits: number[] = [];

  constructor(parts: Parts, private voice: Voice, said: ModelMessage[] = []) {
    this.parts = parts;
    this.said = said;
    this.timing = { ...TIMING, ...parts.timing };
  }

  /** Dolphin speaks first, unless this goes on with a call that was cut off. */
  start(): void {
    this.openEars();
    this.openMouth();
    const last = this.said.at(-1);
    // It was cut off before it could answer.
    if (last && isWordsOfUser(last)) return this.think("trouble");
    if (last) return this.listen();
    this.said.push({ role: "user", content: PICKED_UP });
    this.sayLine("hello");
  }

  /** The user picked another voice, and hears it at once. */
  setVoice(voice: Voice): void {
    if (this.isOver || (voice.speaker === this.voice.speaker && voice.pace === this.voice.pace)) return;
    this.voice = voice;
    const wait = this.voiceChangedAt + this.timing.nextVoiceMs - Date.now();
    if (wait > 0) this.after("newVoice", wait, () => this.useVoice());
    else this.useVoice();
  }

  private useVoice(): void {
    this.voiceChangedAt = Date.now();
    if (this.floor.is === "speaking") this.cutIn();
    // What is being written comes in the new voice.
    else this.openMouth();
    if (this.floor.is === "listening" && !this.isUserTalking && !this.heard) this.sayLine("newVoice");
  }

  /**
   * The app lost its line. It plays on what it has, and keeps what the user says until it is back. Gives how much it had
   * not played yet, in milliseconds, for an app that forgets it.
   */
  away(): number {
    const unplayedMs = this.floor.is === "listening" ? 0 : this.floor.turn.playback.leftMs();
    if (this.isAway || this.isOver) return unplayedMs;
    this.isAway = true;
    this.counts.timesAway += 1;
    this.stop("quiet", "news");
    if (this.isHeld()) this.goOn();
    // Half a sentence is not answered before the other half had time to come.
    if (this.isUserTalking) this.waitForWords(this.timing.awayMs);
    else if (this.heard) this.answerAfter(this.timing.awayMs);
    return unplayedMs;
  }

  /** It is back. The last `missingMs` of what Dolphin has said never got there. */
  back(missingMs: number): void {
    if (this.isOver) return;
    this.isAway = false;
    const isMissed = missingMs > HARDLY_ANYTHING_MS;
    if (isMissed && this.floor.is !== "listening") {
      const { turn } = this.floor;
      if (turn.hangsUp) return this.end(turn.hangsUp);
      turn.playback.miss(missingMs);
      this.cutIn();
    }
    this.parts.phone.show(this.floor.is);
    if (this.isUserTalking) this.waitForWords(this.timing.earsMs);
    else if (this.heard) this.answerAfter(this.timing.afterAwayMs);
    else if (isMissed) {
      this.said.push({ role: "user", content: LINE_WAS_GONE });
      this.think("trouble");
    } else if (this.floor.is === "listening") this.waitQuietly();
  }

  /** What the microphone of the user has heard: 16 kHz, mono, 16 bit. */
  hear(sound: Buffer): void {
    if (this.isMuted || this.isOver) return;
    const near = this.parts.hearsEverybody ? sound : this.near.pass(sound, this.floor.is);
    if (near.length === 0) return;
    this.unheard.push(near);
    this.unheardBytes += near.length;
    this.forgetSound(MOST_UNHEARD_BYTES);
    this.ears?.hear(near);
  }

  /** Keeps the newest sound only. */
  private forgetSound(mostBytes: number): void {
    while (this.unheardBytes > mostBytes) this.unheardBytes -= this.unheard.shift()?.length ?? this.unheardBytes;
  }

  setMuted(isMuted: boolean): void {
    this.isMuted = isMuted;
    if (isMuted && this.isUserTalking) {
      // The ears wait for the end of what they were saying, and no sound comes any more.
      this.ears?.endWords();
      this.waitForWords(this.timing.noiseMs);
    }
    if (this.floor.is === "listening") this.waitQuietly();
  }

  /** The user tapped instead of speaking. */
  interrupt(): void {
    if (this.floor.is === "listening") return;
    this.cutIn();
    this.waitQuietly();
  }

  /** Brings something up as soon as nobody is speaking. */
  tell(news: News): void {
    this.news.push(news);
    if (this.floor.is === "listening") this.waitQuietly();
  }

  /** What was said up to now stays in `said`. */
  close(): void {
    if (this.isOver) return;
    if (this.floor.is !== "listening") this.record(this.floor.turn);
    if (this.heard) this.addWordsOfUser();
    this.isOver = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    if (this.floor.is !== "listening") this.floor.turn.controller.abort();
    this.ears?.close();
    this.mouth?.close();
    this.unheard = [];
  }

  /** How it went, in numbers and without a word of what was said. */
  numbers() {
    const waits = [...this.waits].sort((a, b) => a - b);
    const waitOf = (share: number) => waits[Math.min(waits.length - 1, Math.floor(waits.length * share))] ?? null;
    return {
      ...this.counts,
      /** From the end of the words of the user to the first sound of Dolphin. */
      usualWaitMs: waitOf(0.5),
      longWaitMs: waitOf(0.95),
      leftOutSeconds: Math.round(this.near.leftOut / 50),
    };
  }

  // The user

  private onHeard(heard: Heard): void {
    if (this.isOver) return;
    switch (heard.type) {
      case "started":
        this.hearing = "";
        this.taken = "";
        this.mayBeEcho = this.floor.is === "speaking";
        if (!this.isUserTalking && !this.heard && !this.isUnanswered()) this.turnBeganAt = Date.now();
        this.waitForWords(this.timing.earsMs);
        if (!this.isNoisy()) this.hold();
        break;
      case "words": {
        // The same words again are no news: a noise keeps the ears open after the user has stopped.
        if (heard.text === this.hearing) break;
        this.hearing = heard.text;
        const text = withoutTaken(heard.text, this.taken);
        this.waitForWords(isMoreThanListening(text) ? this.timing.sameWordsMs : this.timing.earsMs);
        this.parts.phone.caption("user", join(this.heard, text));
        if (this.isEchoOfDolphin(text)) this.goOn();
        else if (this.isSureToTakeTheFloor(text)) {
          this.cutIn();
          this.wasCutOff = true;
        } else this.hold();
        break;
      }
      case "stopped":
        // With words it waits for all of them, or late ones would find Dolphin speaking again.
        if (this.isHeld()) {
          const isWords = isMoreThanListening(this.hearing);
          this.after("goOn", isWords ? this.timing.noiseMs : this.timing.afterNoiseMs, () => this.goOn());
        }
        // The final words follow at once.
        this.waitForWords(this.timing.noiseMs);
        break;
      case "said":
        this.takeWords(heard.text);
    }
  }

  /** `isLate`: no more words came for so long that nobody has to wait any longer. */
  private takeWords(all: string, isLate = false): void {
    const text = withoutTaken(all, this.taken).trim();
    this.taken = "";
    this.hearing = "";
    this.isUserTalking = false;
    this.stop("endOfTurn");
    this.forgetSound(AFTER_WORDS_BYTES);
    const isEcho = this.isEchoOfDolphin(text);
    if (isEcho) this.counts.echoes += 1;
    this.onSaidByUser(isEcho ? "" : text, isLate);
  }

  /** While the user talks nobody else does, so that must not go on for good when the ears say no more. */
  private waitForWords(ms: number): void {
    this.isUserTalking = true;
    this.stop("quiet", "news");
    this.after("endOfTurn", this.isAway ? Math.max(ms, this.timing.awayMs) : ms, () => this.stopHearing());
  }

  /** Takes what was heard up to now for all of it. */
  private stopHearing(): void {
    const text = this.hearing;
    this.takeWords(text, true);
    // Its end may still come, and has them once more.
    this.taken = text;
    // Another line would hear it once more.
    if (!this.ears) this.forgetSound(0);
  }

  /** Whether words that are not final are enough to end what Dolphin does. Until then it is only quiet. */
  private isSureToTakeTheFloor(text: string): boolean {
    if (this.floor.is === "listening" || !this.takesTheFloor(text)) return false;
    // Before its first word nothing is lost but time, and whoever goes on with their sentence saves an answer.
    return isSureToCutIn(text, this.floor.is === "thinking" ? 2 : 3);
  }

  private takesTheFloor(text: string): boolean {
    return isMoreThanListening(text) && !isFragment(text) && !asksWhetherAnyoneIsThere(text) && !this.isEchoOfDolphin(text);
  }

  private isEchoOfDolphin(text: string): boolean {
    if (!this.mayBeEcho || !text) return false;
    if (this.floor.is === "speaking") return isEcho(text, this.floor.turn.heardWords(20));
    // Whoever repeats the end of a question to answer it takes longer than its echo.
    return Date.now() - this.spokeUntil < ECHO_ENDS_WITHIN_MS && isEcho(text, this.lastPlayed);
  }

  private onSaidByUser(text: string, isLate: boolean): void {
    const isWords = text !== "" && !isFragment(text);
    this.near.endOfWords(isWords);
    if (!isWords) this.counts.nothingHeard += 1;
    if (this.floor.is !== "listening") {
      const { turn } = this.floor;
      const isAnswer = isWords && this.isAnswerTo(turn, text);
      if (!isAnswer && !this.takesTheFloor(text)) {
        // "Hello?" while it thinks: they want to know that someone is there, and still want their answer.
        if (asksWhetherAnyoneIsThere(text) && !turn.words) this.say(turn, this.lineFor("oneSecond"));
        return this.goOn();
      }
      // Whoever answers a question has heard it.
      this.cutIn(isAnswer);
    }
    if (text) {
      this.heard = join(this.heard, text);
      this.heardAt = Date.now();
      this.parts.phone.caption("user", this.heard);
    }
    if (!this.heard) return this.wasCutOff ? this.goBack() : this.listen();
    const isLong = Date.now() - this.turnBeganAt > LONGEST_TURN_MS;
    const wait = isLate || isLong ? 0 : patienceMs(this.heard, { wasAsked: this.wasAsked(), extraMs: this.extraMs });
    this.answerAfter(this.isAway ? Math.max(wait, this.timing.awayMs) : wait);
  }

  private answerAfter(ms: number): void {
    this.after("endOfTurn", ms, () => {
      const isNothing = isFragment(this.heard) && !this.wasAsked();
      if (isNothing) {
        this.heard = "";
        return this.wasCutOff ? this.goBack() : this.listen();
      }
      const isAMoment = wantsAMoment(this.heard) && !this.wasAsked();
      this.addWordsOfUser();
      this.wasCutOff = false;
      this.goneBack = 0;
      this.hasAskedForAMoment = isAMoment;
      if (isAMoment) return this.listen();
      this.think("trouble");
    });
  }

  /** It fell silent for nothing. What the user has asked is still open, or it goes on from where it was. */
  private goBack(): void {
    this.wasCutOff = false;
    this.counts.cutInsForNothing += 1;
    this.goneBack += 1;
    if (this.goneBack > GOES_BACK) return this.listen();
    if (this.said.at(-1)?.role === "assistant") this.said.push({ role: "user", content: NOISE_CUT_IN });
    this.think("trouble");
  }

  private isUnanswered(): boolean {
    const last = this.said.at(-1);
    return last !== undefined && isWordsOfUser(last);
  }

  /** The last words of Dolphin were a question, so that a few words are a whole answer. */
  private wasAsked(): boolean {
    const last = this.said.at(-1);
    return last?.role === "assistant" && typeof last.content === "string" && endOfQuestion(last.content) !== -1;
  }

  private addWordsOfUser(): void {
    const last = this.said.at(-1);
    const words = this.heard;
    this.heard = "";
    this.hasAsked = false;
    if (last && isWordsOfUser(last)) {
      // They went on before Dolphin made a sound.
      if (!this.hasAskedForAMoment) {
        this.extraMs = Math.min(LONGEST_PAUSE_MS, this.extraMs + LONGER_PAUSE_MS);
        this.counts.wentOn += 1;
      }
      this.said[this.said.length - 1] = { role: "user", content: join(String(last.content), words) };
    } else {
      this.extraMs = Math.max(0, this.extraMs - LONGER_PAUSE_MS / 6);
      if (this.hasStoppedLooking) this.said.push({ role: "user", content: STOPPED_LOOKING });
      this.said.push({ role: "user", content: words });
    }
    this.hasStoppedLooking = false;
    this.parts.onChange();
  }

  /**
   * Whether these words answer what Dolphin asks before it has said all of it. A "yes" does from shortly before the end
   * of the question, also when something comes after it, as in "Shall I? Just say yes." A "hmm" never does.
   */
  private isAnswerTo({ isWritten, waiting, playback, words }: Turn, text: string): boolean {
    const end = endOfQuestion(words);
    if (!isWritten || waiting.length > 0 || end === -1) return false;
    // Whoever has heard less than that goes on with their own words.
    const least = isYes(text) ? 0.1 : isMoreThanListening(text) ? 0.5 : 2;
    if (playback.heardShare() < least) return false;
    const afterItMs = ((words.length - end) / words.length) * playback.lengthMs();
    return playback.leftMs() < NEARLY_OVER_MS + afterItMs;
  }

  // Who has the floor

  private isHeld(): boolean {
    return this.floor.is === "speaking" && this.floor.isHeld;
  }

  private hold(): void {
    if (this.floor.is !== "speaking") return;
    if (!this.floor.isHeld) {
      this.counts.pauses += 1;
      this.floor = { ...this.floor, isHeld: true };
      this.stop("played");
      this.floor.turn.playback.hold();
      this.parts.phone.hold();
    }
    this.after("goOn", this.timing.noiseMs, () => this.goOn());
  }

  private goOn(): void {
    this.stop("goOn");
    if (this.floor.is !== "speaking" || !this.floor.isHeld) return;
    this.counts.pausesForNothing += 1;
    this.falseAlarms.push(Date.now());
    this.floor = { ...this.floor, isHeld: false };
    this.floor.turn.playback.goOn();
    this.parts.phone.goOn();
    this.settle(this.floor.turn);
  }

  /** It fell quiet again and again, and nobody had said anything. */
  private isNoisy(): boolean {
    this.falseAlarms = this.falseAlarms.filter((at) => at > Date.now() - FALSE_ALARMS_WITHIN_MS);
    return this.falseAlarms.length >= FALSE_ALARMS;
  }

  private cutIn(hasHeardAll = false): void {
    if (this.floor.is === "listening") return;
    const { turn } = this.floor;
    this.counts.cutIns += 1;
    this.falseAlarms = [];
    this.hasStoppedLooking ||= turn.isLookingUp;
    this.keepLastPlayed(turn);
    this.record(turn, hasHeardAll);
    turn.controller.abort();
    this.parts.phone.drop();
    this.parts.onChange();
    this.stop("goOn", "played", "silence", "stalled");
    this.floor = { is: "listening" };
    // The voice cannot be told to stop, only to hang up. A new line is ready before it is needed.
    this.openMouth();
    this.parts.phone.show("listening");
  }

  /** It may still come back from the loudspeaker. */
  private keepLastPlayed(turn: Turn): void {
    this.lastPlayed = turn.heardWords();
    this.spokeUntil = Date.now();
  }

  private listen(): void {
    this.floor = { is: "listening" };
    this.parts.phone.show("listening");
    this.waitQuietly();
  }

  private waitQuietly(): void {
    if (this.isUserTalking || this.heard || this.isAway) return;
    if (this.news.length > 0) return this.after("news", this.timing.beforeNewsMs, () => this.bringUpNews());
    const { quietMs, quietWhileBusyMs, quietWhileMutedMs } = this.timing;
    const wait = this.isMuted ? quietWhileMutedMs : !this.hasAsked && this.parts.isBusy() ? quietWhileBusyMs : quietMs;
    this.after("quiet", wait, () => {
      if (!this.hasAsked && !this.isMuted) {
        this.hasAsked = true;
        this.sayLine("stillThere");
      } else {
        this.sayLine("goodbye", "silence");
      }
    });
  }

  private bringUpNews(): void {
    const news = this.news.shift();
    if (!news) return;
    if ("line" in news) return this.sayLine(news.line);
    this.said.push({ role: "user", content: news.event });
    this.think("trouble");
  }

  // Dolphin

  private takeFloor(onFailure: Line): Turn {
    this.stop("quiet", "news", "endOfTurn");
    if (Date.now() - this.earsOpenedAt > OLD_EARS_MS && !this.isUserTalking) this.openEars();
    const turn = new Turn(onFailure);
    this.floor = { is: "thinking", turn };
    return turn;
  }

  private sayLine(line: Line, hangsUp: EndReason | null = null): void {
    const turn = this.takeFloor(line);
    turn.hangsUp = hangsUp;
    turn.progress.text = this.lineFor(line);
    this.say(turn, turn.progress.text);
    turn.isWritten = true;
    this.settle(turn);
  }

  private lineFor(line: Line): string {
    this.lastLine = lineFor(line, codeOf(this.style().language), this.lastLine);
    return this.lastLine;
  }

  private think(onFailure: Line): void {
    const turn = this.takeFloor(onFailure);
    this.counts.answers += 1;
    this.parts.phone.show("thinking");
    this.fillSilence(turn, this.timing.firstWordsMs);
    void this.write(turn).catch((error: unknown) => {
      if (turn.controller.signal.aborted) return;
      this.fail(turn, String(error));
    });
  }

  private async write(turn: Turn): Promise<void> {
    const { signal } = turn.controller;
    const sayWhatIsWhole = (isAll = false) => {
      for (const sentence of turn.reader.read(turn.progress.text, isAll)) this.say(turn, sentence);
    };
    for await (const event of this.parts.think([...this.said], this.style(), signal)) {
      if (signal.aborted) return;
      if (event.type === "failed") return this.fail(turn, event.failure.message);
      if (event.type === "asked") {
        sayWhatIsWhole(true);
        // Not left to the model, which would now and then say that it is done.
        if (!event.isAgreed) this.say(turn, this.lineFor("onScreen"));
        else if (!turn.words) this.say(turn, this.lineFor("onIt"));
        continue;
      }
      // A finished step takes its text along.
      if (event.type === "step") sayWhatIsWhole(true);
      turn.progress = advance(turn.progress, event);
      if (event.type === "text" || event.type === "rewind") sayWhatIsWhole();
      if (event.type === "step") {
        turn.isLookingUp = false;
        turn.reader.restart();
      }
      if (event.type === "tool-call") {
        turn.isLookingUp = true;
        sayWhatIsWhole(true);
        if (!turn.words && WEB_TOOLS.includes(event.tool)) this.say(turn, this.lineFor("oneSecond"));
        this.fillSilence(turn, turn.words ? this.timing.slowToolMs : this.timing.firstWordsMs);
      }
      // After a goodbye there is nothing to add.
      if (turn.hangsUp && event.type === "step") {
        if (!turn.words) this.say(turn, this.lineFor("goodbye"));
        break;
      }
    }
    sayWhatIsWhole(true);
    // The model does not always hang up after its goodbye, and then both would wait.
    const asked = this.said.filter(isWordsOfUser).at(-1)?.content;
    if (isGoodbye(String(asked ?? "")) && isGoodbye(turn.words)) turn.hangsUp ??= "goodbye";
    turn.isWritten = true;
    this.stop("silence");
    this.settle(turn);
  }

  private fillSilence(turn: Turn, afterMs: number): void {
    this.after("silence", afterMs, () => {
      if (turn.isWritten || turn.fillers >= FILLERS) return;
      const isSpeaking = turn.waiting.length > 0 || turn.playback.leftMs() > 0;
      if (!isSpeaking) {
        turn.fillers += 1;
        this.say(turn, this.lineFor(turn.words ? "almostThere" : "oneSecond"));
      }
      this.fillSilence(turn, turn.playback.leftMs() + this.timing.slowToolMs);
    });
  }

  private fail(turn: Turn, problem: string): void {
    this.parts.warn(`Could not answer: ${problem}`);
    this.stop("silence");
    turn.progress = { ...turn.progress, text: this.lineFor(turn.onFailure) };
    this.say(turn, turn.progress.text);
    turn.isWritten = true;
    this.settle(turn);
  }

  private style(): SpeakingStyle {
    const words = this.said.filter(isWordsOfUser).map(({ content }) => String(content));
    return { language: languageToSpeak([...words, this.heard]), isWoman: this.voice.isWoman };
  }

  /** Called from the call when the user said goodbye. */
  hangUp(): void {
    if (this.floor.is !== "listening") this.floor.turn.hangsUp = "goodbye";
  }

  private say(turn: Turn, sentence: string): void {
    const words = toSpeech(sentence);
    if (!/[\p{L}\p{N}]/u.test(words) || (turn.words && isHelpdesk(words))) return;
    turn.words = join(turn.words, words);
    turn.waiting.push(words);
    this.parts.phone.caption("dolphin", turn.words);
    this.expectVoice();
    // Without a line it is said once there is one again.
    this.mouth?.say(words, languageOf(words));
  }

  private expectVoice(): void {
    this.after("stalled", this.timing.voiceMs, () => this.loseMouth("it says nothing"));
  }

  private onSound(sound: Buffer): void {
    if (this.isOver || this.floor.is === "listening") return;
    const { turn } = this.floor;
    turn.hasBegun = true;
    if (this.floor.is === "thinking") {
      this.floor = { is: "speaking", turn, isHeld: false };
      this.parts.phone.show("speaking");
      if (this.heardAt > 0) this.waits.push(Date.now() - this.heardAt);
      this.heardAt = 0;
      if (this.isUserTalking) this.hold();
    }
    this.expectVoice();
    turn.playback.add(sound.length / 2 / (SPOKEN_RATE / 1000));
    this.parts.phone.play(sound);
  }

  private onSentenceSaid(): void {
    if (this.isOver || this.floor.is === "listening") return;
    const { turn } = this.floor;
    turn.sounded = join(turn.sounded, turn.waiting.shift() ?? "");
    turn.hasBegun = false;
    if (turn.waiting.length === 0) this.stop("stalled");
    this.settle(turn);
  }

  /** Gives the floor back once all of a turn was heard. */
  private settle(turn: Turn): void {
    if (this.floor.is === "listening" || this.floor.turn !== turn || this.isHeld()) return;
    if (!turn.isWritten || turn.waiting.length > 0) return;
    this.after("played", Math.ceil(turn.playback.leftMs()), () => {
      this.keepLastPlayed(turn);
      this.record(turn, true);
      this.floor = { is: "listening" };
      this.parts.onChange();
      if (turn.hangsUp) return this.end(turn.hangsUp);
      this.listen();
    });
  }

  /** What the user heard of a turn, and what it found out. */
  private record(turn: Turn, hasHeardAll = false): void {
    const { progress, words, isWritten, waiting, playback } = turn;
    const isWhole = hasHeardAll || (isWritten && waiting.length === 0 && playback.heardShare() > ALMOST_ALL);
    // As it was said, so that it does not learn from what was left out.
    const cutOff = turn.heardWords().replace(/\s*\S*$/u, "");
    const heard = isWhole ? words : cutOff && `${cutOff}…`;
    this.said.push(...progress.steps.flatMap(onlyTools), ...(heard ? [{ role: "assistant" as const, content: heard }] : []));
  }

  private end(reason: EndReason): void {
    if (this.isOver) return;
    this.close();
    this.parts.onOver(reason);
  }

  // The lines to the ears and the voice

  private openEars(): void {
    this.stop("ears");
    this.ears?.close();
    this.earsOpenedAt = Date.now();
    this.ears = this.parts.openEars(
      (heard) => this.onHeard(heard),
      (why) => {
        this.ears = null;
        if (this.isOver) return;
        this.counts.earsLost += 1;
        // In the middle of a sentence the next line hears all of it once more, and that takes a moment.
        if (this.isUserTalking) this.waitForWords(this.timing.earsMs);
        else this.forgetSound(AFTER_WORDS_BYTES);
        this.comeBack("ears", why, () => {
          this.openEars();
          for (const sound of this.unheard) this.ears?.hear(sound);
        });
      },
      (problem) => this.parts.warn(`The ears: ${problem}`),
    );
  }

  private openMouth(): void {
    this.stop("voice");
    this.mouth?.close();
    this.mouth = this.parts.openMouth(
      this.voice,
      (sound) => this.onSound(sound),
      () => this.onSentenceSaid(),
      (why) => this.loseMouth(why),
      (problem) => this.parts.warn(`The voice left out a sentence: ${problem}`),
    );
    if (this.floor.is === "listening") return;
    for (const words of this.floor.turn.waiting) this.mouth.say(words, languageOf(words));
  }

  private loseMouth(why: string): void {
    this.mouth?.close();
    this.mouth = null;
    if (this.isOver) return;
    this.counts.voiceLost += 1;
    this.stop("stalled");
    this.comeBack("voice", why, () => {
      this.openMouth();
      if (this.floor.is !== "listening" && this.floor.turn.waiting.length > 0) this.expectVoice();
    });
  }

  private comeBack(line: LineName, why: string, open: () => void): void {
    this.parts.warn(`The ${line} went away: ${why}`);
    const recent = this.breaks[line].filter((at) => at > Date.now() - BREAKS_WITHIN_MS);
    this.breaks[line] = [...recent, Date.now()];
    const wait = OPEN_AGAIN_MS[recent.length];
    if (wait === undefined) return this.end("trouble");
    // Not all at the same moment, when Sarvam has let go of everybody.
    this.after(line, wait * (1 + Math.random() / 2), open);
  }

  private after(name: TimerName, ms: number, act: () => void): void {
    this.stop(name);
    this.timers.set(name, setTimeout(() => !this.isOver && act(), ms));
  }

  private stop(...names: TimerName[]): void {
    for (const name of names) clearTimeout(this.timers.get(name));
  }
}

function join(before: string, after: string): string {
  return [before, after].filter(Boolean).join(" ");
}

/** The words of a turn that was cut off are counted apart from what its tools found. */
function onlyTools(message: ModelMessage): ModelMessage[] {
  if (message.role !== "assistant") return [message];
  if (typeof message.content === "string") return [];
  const calls = message.content.filter(({ type }) => type === "tool-call");
  return calls.length > 0 ? [{ ...message, content: calls }] : [];
}
