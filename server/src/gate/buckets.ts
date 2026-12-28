/**
 * Lets everyone do something a few times at once, and then now and then. It is kept by this server alone: with several,
 * each counts for itself.
 */
export class Buckets {
  private readonly buckets = new Map<string, { left: number; at: number }>();

  /** `burst` at once, and then `perSecond`. */
  constructor(
    private readonly burst: number,
    private readonly perSecond: number,
  ) {}

  /** 0 when it may go on, or how many seconds to wait. */
  take(key: string, now = performance.now()): number {
    const left = this.leftOf(key, now);
    const isFree = left >= 1;
    this.buckets.set(key, { left: isFree ? left - 1 : left, at: now });
    return isFree ? 0 : Math.ceil((1 - left) / this.perSecond);
  }

  /** Forgets who has all of it back. Call it now and then, or every user who ever came stays. */
  tidy(now = performance.now()): void {
    for (const key of this.buckets.keys()) if (this.leftOf(key, now) >= this.burst) this.buckets.delete(key);
  }

  get size(): number {
    return this.buckets.size;
  }

  private leftOf(key: string, now: number): number {
    const bucket = this.buckets.get(key);
    return bucket ? Math.min(this.burst, bucket.left + ((now - bucket.at) / 1_000) * this.perSecond) : this.burst;
  }
}
