/** The app needs a moment before what we sent comes out of the loudspeaker. */
const ON_THE_WAY_MS = 120;

/** What the user has heard so far of what we sent. We only see the clock, not their loudspeaker. */
export class Playback {
  private sentMs = 0;
  private endsAt = 0;
  private heldMs: number | null = null;
  private missingMs = 0;

  add(ms: number, now = Date.now()): void {
    this.sentMs += ms;
    if (this.heldMs !== null) this.heldMs += ms;
    else this.endsAt = Math.max(this.endsAt, now + ON_THE_WAY_MS) + ms;
  }

  hold(now = Date.now()): void {
    this.heldMs ??= this.leftMs(now);
  }

  goOn(now = Date.now()): void {
    if (this.heldMs === null) return;
    this.endsAt = now + this.heldMs;
    this.heldMs = null;
  }

  /** The end of what we sent never got there. */
  miss(ms: number): void {
    this.missingMs = Math.min(this.sentMs, ms);
  }

  lengthMs(): number {
    return this.sentMs;
  }

  leftMs(now = Date.now()): number {
    return this.heldMs ?? Math.max(0, this.endsAt - now);
  }

  /** From 0 to 1, of what was sent. */
  heardShare(now = Date.now()): number {
    if (this.sentMs === 0) return 0;
    return 1 - Math.min(1, Math.max(this.leftMs(now), this.missingMs) / this.sentMs);
  }
}
