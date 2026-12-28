import type { MicrophoneSettings } from '@/lib/call/audio-types';

const LOWEST = -99;
/** Below this the microphone hears a room, and nobody in it. */
const QUIET = -50;

/** How often each loudness occurred, in whole decibels. The loudest that there can be is 0. */
class Levels {
  private readonly counts = new Array<number>(1 - LOWEST).fill(0);
  private total = 0;

  add(decibels: number): void {
    this.counts[decibels - LOWEST] += 1;
    this.total += 1;
  }

  /** What it is not louder than for this share of the time. What is below `from` does not count. */
  at(share: number, from = LOWEST): number | null {
    const counts = this.counts.slice(from - LOWEST);
    let left = counts.reduce((sum, count) => sum + count, 0) * share;
    for (const [index, count] of counts.entries()) {
      left -= count;
      if (count > 0 && left <= 0) return index + from;
    }
    return null;
  }

  shareBelow(decibels: number): number | null {
    const below = this.counts.slice(0, decibels - LOWEST).reduce((sum, count) => sum + count, 0);
    return this.total === 0 ? null : Math.round((100 * below) / this.total) / 100;
  }
}

function decibelsOf(sound: ArrayBuffer): number {
  const samples = new Int16Array(sound);
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const loudness = Math.sqrt(sum / Math.max(1, samples.length)) / 32_768;
  return Math.max(LOWEST, Math.min(0, Math.round(20 * Math.log10(loudness + 1e-9))));
}

/**
 * How well a call could be heard, in numbers. The server logs them, because nobody can tell from "it does not hear
 * me" what was wrong. There is no sound in it and no word.
 */
export class CallReport {
  private readonly levels = new Levels();
  private readonly whileSpeaking = new Levels();
  private readonly startedAt = Date.now();
  private breaks: number[] = [];
  private brokenAt: number | null = null;
  private timesDeaf = 0;
  private lateBytes = 0;

  hear(sound: ArrayBuffer, isDolphinSpeaking: boolean): void {
    (isDolphinSpeaking ? this.whileSpeaking : this.levels).add(decibelsOf(sound));
  }

  /** Not sent, because the line could not keep up. */
  leaveOut(sound: ArrayBuffer): void {
    this.lateBytes += sound.byteLength;
  }

  goDeaf(): void {
    this.timesDeaf += 1;
  }

  break(): void {
    this.brokenAt ??= Date.now();
  }

  mend(): void {
    if (this.brokenAt !== null) this.breaks.push(Date.now() - this.brokenAt);
    this.brokenAt = null;
  }

  /** The levels are in decibels, and 0 is the loudest there can be. */
  toMessage(settings: MicrophoneSettings, takesTurns: boolean): object {
    return {
      type: 'report',
      ...settings,
      takesTurns,
      seconds: Math.round((Date.now() - this.startedAt) / 1_000),
      quietShare: this.levels.shareBelow(QUIET),
      roomLevel: this.levels.at(0.1),
      usualLevel: this.levels.at(0.5, QUIET),
      loudestLevel: this.levels.at(1),
      // Near the usual level it means that Dolphin hears itself.
      levelWhileDolphinSpeaks: this.whileSpeaking.at(0.5),
      timesDeaf: this.timesDeaf,
      breaks: this.breaks.length,
      longestBreakMs: Math.max(0, ...this.breaks),
      leftOutMs: Math.round(this.lateBytes / 32),
    };
  }
}
