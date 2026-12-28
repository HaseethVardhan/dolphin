interface Guest {
  userId: string;
  size: number;
  letIn: () => void;
}

/**
 * Lets only so much in at a time, such as the bytes of the files that are in memory. The others wait, in the order in
 * which they came. It is kept by this server alone.
 */
export class Room {
  private taken = 0;
  private readonly inside = new Map<string, number>();
  private readonly waiting = new Set<Guest>();

  /** `most` for everybody together, and `mostOfUser` guests of one user, so that nobody takes all of it. */
  constructor(
    private readonly most: number,
    private readonly mostOfUser: number,
  ) {}

  /** Gives what to call when it is over. Fails when `signal` says that it has waited for too long. */
  enter(userId: string, size = 1, signal?: AbortSignal): Promise<() => void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const giveUp = () => {
        this.waiting.delete(guest);
        reject(signal?.reason);
        // The next one may be small enough for what is left.
        this.look();
      };
      const guest: Guest = {
        userId,
        // Or it would wait for ever.
        size: Math.min(size, this.most),
        letIn: () => {
          signal?.removeEventListener("abort", giveUp);
          resolve(this.leaveOnce(guest));
        },
      };
      signal?.addEventListener("abort", giveUp, { once: true });
      this.waiting.add(guest);
      this.look();
    });
  }

  private look(): void {
    for (const guest of this.waiting) {
      const inside = this.inside.get(guest.userId) ?? 0;
      if (inside >= this.mostOfUser) continue;
      // Nobody goes past one who needs more, or that one would wait for as long as small ones come.
      if (this.taken + guest.size > this.most) return;
      this.waiting.delete(guest);
      this.taken += guest.size;
      this.inside.set(guest.userId, inside + 1);
      guest.letIn();
    }
  }

  private leaveOnce({ userId, size }: Guest): () => void {
    let isInside = true;
    return () => {
      if (!isInside) return;
      isInside = false;
      this.taken -= size;
      const others = (this.inside.get(userId) ?? 1) - 1;
      if (others > 0) this.inside.set(userId, others);
      else this.inside.delete(userId);
      this.look();
    };
  }
}
