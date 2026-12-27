import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";

import { onCost } from "../agent-core/providers/costs.ts";
import { PrismaService } from "../prisma.service.ts";
import {
  type Amounts,
  dayOf,
  forPeople,
  isOnlyWatching,
  isUnlimited,
  type Kind,
  KINDS,
  LimitReached,
  mostForAll,
  mostOf,
  mostStorage,
  Paused,
  resetsAt,
} from "./limits.ts";
import { type Entry, type Reader, UsageStore } from "./usage.store.ts";

/** What was taken from a day, to give it back when it did not happen. */
export interface Taken {
  userId: string;
  day: string;
  amounts: Amounts;
}

/** What one reply, call or part of longer work asks while it goes on. It never waits for the database. */
export interface Budget {
  /** Whether the money of the day is gone. What is under way then ends with what it has. */
  isSpent(): boolean;
  /** How many of it are left today. */
  left(kind: Kind): number;
}

const WRITE_EVERY_MS = 5_000;
const LOOK_EVERY_MS = 15_000;
const DELETE_OLD_EVERY_MS = 6 * 60 * 60_000;
/** An operator hears of these shares of what all users may cost. */
const WARN_AT = [0.5, 0.8, 1];

/** What people see of it in Settings, in this order. */
const SHOWN: Kind[] = ["replies", "callSeconds", "files", "web", "work"];

/**
 * How much each user may use. What is counted is taken in the transaction of the thing itself, so a request that is sent
 * twice, fails or runs beside another never counts wrongly. A limit stops the next thing, and never what is under way.
 */
@Injectable()
export class UsageService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(UsageService.name);
  /** What was used and is not written yet, by user, day and kind. */
  private waiting = new Map<string, Entry>();
  /** All that was added since the start of this server, by user and kind. Only the difference between two looks counts. */
  private readonly added = new Map<string, number>();
  private pause: Paused | null = null;
  private warned = { day: "", share: 0 };
  private writing: Promise<void> | undefined;
  private timers: NodeJS.Timeout[] = [];

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(UsageStore) private readonly store: UsageStore,
  ) {}

  onApplicationBootstrap(): void {
    onCost((userId, amount) => this.add(userId, { cost: amount }));
    this.timers = [
      setInterval(() => void this.write(), WRITE_EVERY_MS),
      setInterval(() => void this.look(), LOOK_EVERY_MS),
      setInterval(() => void this.deleteOld(), DELETE_OLD_EVERY_MS),
    ];
    for (const timer of this.timers) timer.unref();
    void this.look();
  }

  /** After everything else has stopped, since that is what still costs something. */
  async onApplicationShutdown(): Promise<void> {
    for (const timer of this.timers) clearInterval(timer);
    await this.write();
  }

  /**
   * Whether something new may begin. Throws `Paused` while Dolphin rests, and `LimitReached` when the money of the day is
   * gone. Give it the transaction that is open, if there is one.
   */
  async mayBegin(userId: string, tx: Reader = this.prisma.db): Promise<void> {
    if (isUnlimited(userId)) return;
    if (this.pause) throw this.pause;
    const used = (await this.store.usedOn(tx, userId, dayOf())).cost + this.waitingOf(userId, "cost");
    if (used >= mostOf("cost")) this.refuse(userId, "cost", used);
  }

  /** Takes from the day, or throws `LimitReached`. Then let the transaction fail, or a part of it may stay taken. */
  async take(tx: Reader, userId: string, amounts: Amounts): Promise<Taken> {
    const day = dayOf();
    const isFree = isOnlyWatching() || isUnlimited(userId);
    for (const kind of KINDS) {
      const amount = amounts[kind];
      if (!amount) continue;
      const most = mostOf(kind);
      const used = await this.store.take(tx, { userId, day, kind, amount }, isFree ? Number.MAX_SAFE_INTEGER : most);
      if (used === null) throw new LimitReached(kind, most, (await this.store.usedOn(tx, userId, day))[kind]);
      if (used > most) this.logger.log(`A user is over the limit for ${kind}`);
    }
    return { userId, day, amounts };
  }

  /** The same, in a transaction of its own. */
  takeNow(userId: string, amounts: Amounts): Promise<Taken> {
    return this.prisma.db.transaction((tx) => this.take(tx, userId, amounts));
  }

  /** For when it did not happen, and that was not up to the user. */
  async giveBack({ userId, day, amounts }: Taken): Promise<void> {
    for (const kind of KINDS) {
      const amount = amounts[kind];
      if (amount) await this.store.giveBack({ userId, day, kind, amount });
    }
  }

  /** For what is only known afterwards, such as what an answer has cost. Refuses nothing, and nobody waits for it. */
  add(userId: string, amounts: Amounts): void {
    const day = dayOf();
    for (const kind of KINDS) {
      const amount = Math.round(amounts[kind] ?? 0);
      if (amount <= 0) continue;
      this.keep({ userId, day, kind, amount });
      const key = `${userId} ${kind}`;
      this.added.set(key, (this.added.get(key) ?? 0) + amount);
    }
  }

  /** Throws `LimitReached` when a file of this size no longer fits. */
  async requireRoom(tx: Reader, userId: string, bytes: number): Promise<void> {
    if (isOnlyWatching() || isUnlimited(userId)) return;
    const used = await this.store.storageOf(tx, userId);
    if (used + bytes > mostStorage()) throw new LimitReached("storage", mostStorage(), used);
  }

  /** How much is left of the day. It reads what was used once, and then counts along with what this server adds. */
  async budgetFor(userId: string): Promise<Budget> {
    const isFree = isOnlyWatching() || isUnlimited(userId);
    const before = await this.store.usedOn(this.prisma.db, userId, dayOf());
    const waiting = Object.fromEntries(KINDS.map((kind) => [kind, this.waitingOf(userId, kind)]));
    const addedOf = (kind: Kind) => this.added.get(`${userId} ${kind}`) ?? 0;
    const start = Object.fromEntries(KINDS.map((kind) => [kind, addedOf(kind)]));
    const left = (kind: Kind) => {
      if (isFree) return Number.POSITIVE_INFINITY;
      return mostOf(kind) - before[kind] - (waiting[kind] ?? 0) - Math.max(0, addedOf(kind) - (start[kind] ?? 0));
    };
    return { left: (kind) => Math.max(0, left(kind)), isSpent: () => left("cost") <= 0 };
  }

  /** What the user sees of it. Money is not part of that. */
  async view(userId: string) {
    const { db } = this.prisma;
    const [used, storage] = await Promise.all([
      this.store.usedOn(db, userId, dayOf()),
      this.store.storageOf(db, userId),
    ]);
    return {
      resetsAt: resetsAt().toISOString(),
      isPaused: this.pause !== null && !isUnlimited(userId),
      today: SHOWN.map((kind) => {
        const most = forPeople(kind, mostOf(kind));
        const amount = forPeople(kind, used[kind] + this.waitingOf(userId, kind));
        return { kind, used: Math.min(amount, most), most };
      }),
      storage: { usedMb: forPeople("storage", storage), mostMb: forPeople("storage", mostStorage()) },
    };
  }

  /** Writes what was added. What cannot be written waits for the next time. */
  write(): Promise<void> {
    this.writing ??= this.writeAll().finally(() => (this.writing = undefined));
    return this.writing;
  }

  private async writeAll(): Promise<void> {
    if (this.waiting.size === 0) return;
    const entries = [...this.waiting.values()];
    this.waiting = new Map();
    try {
      await this.store.addAll(entries);
    } catch (error) {
      for (const entry of entries) this.keep(entry);
      this.logger.warn(`Could not write what was used, and will try again: ${String(error)}`);
    }
  }

  private keep(entry: Entry): void {
    const key = `${entry.userId} ${entry.day} ${entry.kind}`;
    this.waiting.set(key, { ...entry, amount: entry.amount + (this.waiting.get(key)?.amount ?? 0) });
  }

  private waitingOf(userId: string, kind: Kind): number {
    return this.waiting.get(`${userId} ${dayOf()} ${kind}`)?.amount ?? 0;
  }

  private refuse(userId: string, kind: Kind, used: number): void {
    if (isOnlyWatching()) this.logger.log(`A user is over the limit for ${kind}`);
    else throw new LimitReached(kind, mostOf(kind), used);
  }

  /**
   * Whether Dolphin rests, looked at now and then: an operator has paused it, or the day has cost as much as it may. When
   * the database does not answer, the last answer stays: a limit must not be what stops the service.
   */
  async look(): Promise<void> {
    const day = dayOf();
    try {
      const [settings, cost] = [await this.store.settings(), await this.store.costOfAll(day)];
      const most = mostForAll(settings.get("rupees_for_all"));
      this.warn(day, most > 0 ? cost / most : 1);
      if (settings.has("pause")) this.pause = new Paused(settings.get("pause")?.trim() || null, null);
      else this.pause = cost >= most && !isOnlyWatching() ? new Paused(null, resetsAt()) : null;
    } catch (error) {
      this.logger.warn(`Could not look at what today has cost: ${String(error)}`);
    }
  }

  private warn(day: string, share: number): void {
    if (this.warned.day !== day) this.warned = { day, share: 0 };
    const reached = WARN_AT.filter((at) => share >= at).at(-1) ?? 0;
    if (reached <= this.warned.share) return;
    this.warned.share = reached;
    if (reached < 1) this.logger.warn(`Today has cost ${reached * 100}% of what all users together may cost`);
    else this.logger.error("Today has cost as much as all users together may cost. Nothing new begins until midnight in India");
  }

  private async deleteOld(): Promise<void> {
    // Only the difference between two looks matters, and nobody looks back this far.
    this.added.clear();
    await this.store.deleteOld().catch((error) => this.logger.warn(`Could not delete old counts: ${String(error)}`));
  }
}
