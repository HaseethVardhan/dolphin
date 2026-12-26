/** From one bubble to the next, as long as it takes to see that there is another. */
const BEAT_MS = 300;
/** Nobody should wait for the end of a long reply, so after a few bubbles the rest come quickly. */
const CALM_BEATS = 4;
const QUICK_BEAT_MS = 110;
/** The list first moves to where the bubbles will be, so they appear in a place that stands still. */
const SETTLE_MS = 160;

/**
 * Gives each new bubble its moment. All of them are in their places from the start, and only wait to be
 * seen, so nothing moves while they come in.
 */
export class Cascade {
  private freeAt = 0;
  private taken = 0;

  /** How long the next bubble waits from `now`. */
  next(now: number): number {
    // After a pause a new row begins.
    if (now > this.freeAt) this.taken = 0;
    const at = Math.max(now + SETTLE_MS, this.freeAt);
    this.taken += 1;
    this.freeAt = at + (this.taken < CALM_BEATS ? BEAT_MS : QUICK_BEAT_MS);
    return at - now;
  }

  /** How long until all of them are there. */
  rest(now: number): number {
    return Math.max(0, this.freeAt - now);
  }
}
