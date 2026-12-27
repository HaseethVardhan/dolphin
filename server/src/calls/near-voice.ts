const RATE = 16_000;
const FRAMES_A_SECOND = 50;
/** Sound is looked at in pieces of 20 ms. */
const FRAME_BYTES = (RATE / FRAMES_A_SECOND) * 2;

/**
 * How much softer than usual the user may be in a loud room. Tried with the real speech recognition: with 10 dB a
 * television 12 dB below the user still ran into every sentence, and with 6 dB each sentence came out whole.
 */
const SOFTER_DB = 6;
/** The same for whoever cuts in while Dolphin speaks, which nobody does softly. */
const SOFTER_TO_CUT_IN_DB = 3;
/** Louder than the room by this much is enough, however soft it is. So in a quiet room even a whisper passes. */
const LOUDER_THAN_ROOM_DB = 5;
/** A room this much quieter than the user has nobody else in it. Then everything passes as it is. */
const QUIET_ROOM_DB = 30;
/** Between two words, and for the end of the last one. */
const HANGOVER = 0.4 * FRAMES_A_SECOND;
/** The beginning of a word is soft, so a little from before it goes along. */
const PRE_ROLL = 0.24 * FRAMES_A_SECOND;
/** Shorter than this is a knock, and no word. */
const WORD = 0.3 * FRAMES_A_SECOND;
/** The loudest moments of a television are as loud as the user, but shorter than any sound of a word. */
const SOUND = 5;
const LOUD_OF_THAT = 3;
/** What the room sounds like comes from the last seconds, and is known after a third of one. */
const ROOM = 5 * FRAMES_A_SECOND;
const ROOM_KNOWN_AFTER = 0.3 * FRAMES_A_SECOND;
/** Somebody who has just spoken may go on, which is not the room. */
const AFTER_THE_USER = 0.7 * FRAMES_A_SECOND;
/** In their own turn they may also go on much more softly. After this long it is somebody else. */
const LONG_AFTER_THE_USER = 2 * FRAMES_A_SECOND;
/** While it is the turn of the user the room does not become quieter any faster than this. */
const QUIETER_A_FRAME_DB = 3 / FRAMES_A_SECOND;
/** How loud the user usually is comes from this many of the last times they spoke. */
const TIMES = 5;
/** Until somebody has spoken, all that comes back while Dolphin says hello can be Dolphin. */
const MOST_HELD_BACK = 5 * FRAMES_A_SECOND;
/** Its last word is over by then, and whoever still speaks is somebody else. */
const STILL_SPEAKS_AFTER = 0.5 * FRAMES_A_SECOND;
const SILENCE_DB = -90;

/** Who has the floor. While Dolphin speaks, some of it comes back from the loudspeaker. */
type Floor = "listening" | "thinking" | "speaking";

/**
 * Leaves out people and a television in the same room, and Dolphin itself where it comes back from the loudspeaker. Speech recognition writes down whoever it hears, so next to a
 * television it never finds the end of what the user says. The user is close to the microphone, and louder. What is much
 * quieter than they usually are, and hardly louder than the room, is not them, and silence is passed on in its place.
 *
 * It goes by loudness alone: words come too late, because next to a television they do not come at all. In a quiet room,
 * and until it has heard the user and the room, everything passes. Only the hello of Dolphin is not interrupted: what is
 * heard meanwhile waits until it is clear whether somebody else goes on speaking.
 */
export class NearVoice {
  /** How loud the user was the last times, in dB below the loudest that there is. */
  private times: number[] = [];
  /** The same for the turn of theirs that goes on. */
  private thisTime: number | null = null;
  /** The last few frames, to tell a word from a knock. */
  private latest: number[] = [];
  /** How loud it was while nobody spoke who sounds like the user. */
  private inRoom: number[] = [];
  private room: number | null = null;
  /** The same while Dolphin speaks. It is known from the last time, so the first word that comes back is left out too. */
  private readonly inEcho: number[] = [];
  private echo: number | null = null;
  /** What was left out just now. */
  private before: Buffer[] = [];
  private heldBack: { sound: Buffer; level: number }[] = [];
  /** Since when Dolphin is quiet, while something is held back. */
  private decidesAt: number | null = null;
  private rest: Buffer = Buffer.alloc(0);
  private frame = 0;
  private nearUntil = 0;
  /** When somebody was last as loud as the user is, and whether that was in this turn of theirs. */
  private userAt = -AFTER_THE_USER;
  private hasSpoken = false;
  private floor: Floor = "speaking";
  /** How much was left out, in frames, for the log. */
  leftOut = 0;

  /** What to pass on of some sound: 16 kHz, mono, 16 bit. */
  pass(sound: Buffer, floor: Floor): Buffer {
    if (floor !== this.floor) {
      this.decidesAt = this.heldBack.length > 0 && floor === "listening" ? this.frame + STILL_SPEAKS_AFTER : null;
      this.floor = floor;
      // In their own turn the user may have spoken softly, which is not the room either.
      this.inRoom = [];
      this.thisTime = null;
      this.hasSpoken = false;
    }
    const all = this.rest.length > 0 ? Buffer.concat([this.rest, sound]) : sound;
    const whole = all.length - (all.length % FRAME_BYTES);
    // What does not fill a frame waits for the next sound.
    this.rest = Buffer.from(all.subarray(whole));
    const passed: Buffer[] = [];
    for (let at = 0; at < whole; at += FRAME_BYTES) passed.push(...this.passFrame(all.subarray(at, at + FRAME_BYTES)));
    return Buffer.concat(passed);
  }

  /** What was heard until now is over. `isUser`: those were words, and not a horn or a dish. */
  endOfWords(isUser: boolean): void {
    if (isUser && this.thisTime !== null) this.times = [...this.times, this.thisTime].slice(-TIMES);
    this.thisTime = null;
    this.hasSpoken = false;
  }

  private passFrame(sound: Buffer): Buffer[] {
    const level = levelOf(sound);
    this.frame += 1;
    this.listenToUser(level);
    if (this.floor === "speaking") this.listenToEcho(level);
    else this.listenToRoom(level);

    if (this.decidesAt !== null || (this.floor === "speaking" && this.usual() === null)) return this.holdBack(sound, level);
    const least = this.leastLevel();
    const isNear = least !== null && this.latest.slice(-SOUND).filter((one) => one >= least).length >= LOUD_OF_THAT;
    if (isNear) this.nearUntil = this.frame + HANGOVER;
    if (least === null || this.frame <= this.nearUntil) {
      const passed = [...this.before, sound];
      this.before = [];
      return passed;
    }
    this.leftOut += 1;
    // A copy, because the memory that it is in may be used again.
    this.before = [...this.before, Buffer.from(sound)].slice(-PRE_ROLL);
    return [Buffer.alloc(sound.length)];
  }

  private holdBack(sound: Buffer, level: number): Buffer[] {
    this.heldBack = [...this.heldBack, { sound: Buffer.from(sound), level }].slice(-MOST_HELD_BACK);
    if (this.decidesAt === null || this.frame < this.decidesAt) return [];
    const all = this.heldBack;
    this.heldBack = [];
    this.decidesAt = null;
    // As loud as what came before, and for as long as a word.
    const before = shareOf(all.map((one) => one.level), 0.75);
    const isSomebody = before > SILENCE_DB + QUIET_ROOM_DB && shareOf(this.latest, 0.4) > before - SOFTER_DB;
    return isSomebody ? all.map((one) => one.sound) : [Buffer.alloc(sound.length)];
  }

  /** What is quieter than this is not the user. Null when everything passes. */
  private leastLevel(): number | null {
    const usual = this.usual();
    const isSpeaking = this.floor === "speaking";
    const others = isSpeaking ? this.echo : (this.room ?? this.echo);
    if (usual === null || others === null || others < usual - QUIET_ROOM_DB) return null;
    return Math.min(usual - (isSpeaking ? SOFTER_TO_CUT_IN_DB : SOFTER_DB), others + LOUDER_THAN_ROOM_DB);
  }

  /** How loud the user is. One time that was much louder does not count, unless it is this one. */
  private usual(): number | null {
    const before = this.times.length > 0 ? shareOf(this.times, 0.5) : null;
    if (before === null || this.thisTime === null) return before ?? this.thisTime;
    return Math.max(before, this.thisTime);
  }

  private listenToUser(level: number): void {
    const isListening = this.floor === "listening";
    this.latest = [...this.latest, level].slice(-WORD);
    // While Dolphin has the floor, the loudest can be Dolphin.
    if (isListening && this.latest.length === WORD) {
      this.thisTime = Math.max(this.thisTime ?? SILENCE_DB, shareOf(this.latest, 0.4));
    }
    const usual = this.usual();
    if (usual === null || level < usual - SOFTER_DB) return;
    this.userAt = this.frame;
    this.hasSpoken ||= isListening;
  }

  private listenToEcho(level: number): void {
    if (this.frame - this.userAt <= AFTER_THE_USER) return;
    this.inEcho.push(level);
    if (this.inEcho.length > ROOM) this.inEcho.shift();
    if (this.inEcho.length >= ROOM_KNOWN_AFTER && this.frame % 5 === 0) this.echo = shareOf(this.inEcho, 0.9);
  }

  private listenToRoom(level: number): void {
    const isListening = this.floor === "listening";
    const quietFor = this.frame - this.userAt;
    if (quietFor <= AFTER_THE_USER) {
      // From now on it is what comes after them.
      if (isListening) this.inRoom = [];
      return;
    }
    this.inRoom = [...this.inRoom, level].slice(-ROOM);
    // Every frame would be a lot of sorting for nothing.
    if (this.inRoom.length < ROOM_KNOWN_AFTER || this.frame % 5 !== 0) return;
    const loud = shareOf(this.inRoom, 0.9);
    const before = this.room ?? this.echo;
    const isSomebodyElse = this.hasSpoken && quietFor > LONG_AFTER_THE_USER && loud > (before ?? SILENCE_DB);
    if (!isListening || isSomebodyElse) this.room = loud;
    else if (before !== null && loud < before) this.room = Math.max(loud, before - 5 * QUIETER_A_FRAME_DB);
  }
}

/** The loudness of some samples, in dB below the loudest that there is. */
function levelOf(sound: Buffer): number {
  let sum = 0;
  for (let at = 0; at < sound.length; at += 2) sum += sound.readInt16LE(at) ** 2;
  const loudness = Math.sqrt(sum / (sound.length / 2)) / 32_768;
  return loudness > 0 ? Math.max(SILENCE_DB, 20 * Math.log10(loudness)) : SILENCE_DB;
}

/** The level that `share` of all are below. */
function shareOf(levels: number[], share: number): number {
  const sorted = [...levels].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? SILENCE_DB;
}
