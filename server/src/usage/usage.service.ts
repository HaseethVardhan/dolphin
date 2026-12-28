import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";

import { PrismaService } from "../prisma.service.ts";
import { type Amounts, dayOf, forPeople, type Kind, KINDS, LimitReached, mostOf, mostStorage, resetsAt } from "./limits.ts";
import { type Reader, UsageStore } from "./usage.store.ts";

/** What was taken from a day, to give it back when it did not happen. */
export interface Taken {
  userId: string;
  day: string;
  amounts: Amounts;
}

const DELETE_OLD_EVERY_MS = 6 * 60 * 60_000;
/** What people see of it in Settings, in this order. */
const SHOWN: Kind[] = ["files", "work"];

/**
 * How much each user may use of what takes storage or a lot of work. It is taken in the transaction of the thing itself,
 * so a request that is sent twice, fails or runs beside another never counts wrongly. The counts stay when a user deletes
 * everything, or that would give them the day once more.
 */
@Injectable()
export class UsageService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(UsageService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(UsageStore) private readonly store: UsageStore,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.deleteOld(), DELETE_OLD_EVERY_MS);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** Takes from the day, or throws `LimitReached`. Then let the transaction fail, or a part of it may stay taken. */
  async take(tx: Reader, userId: string, amounts: Amounts): Promise<Taken> {
    const day = dayOf();
    for (const kind of KINDS) {
      const amount = amounts[kind];
      if (!amount) continue;
      const used = await this.store.take(tx, { userId, day, kind, amount }, mostOf(kind));
      if (used === null) throw new LimitReached(kind, mostOf(kind), (await this.store.usedOn(tx, userId, day))[kind]);
    }
    return { userId, day, amounts };
  }

  /** Throws `LimitReached` when the day has no room for it. Takes nothing, so it is only a first look. */
  async requireLeft(userId: string, amounts: Amounts): Promise<void> {
    const used = await this.store.usedOn(this.prisma.db, userId, dayOf());
    for (const kind of KINDS) {
      const amount = amounts[kind];
      if (amount && used[kind] + amount > mostOf(kind)) throw new LimitReached(kind, mostOf(kind), used[kind]);
    }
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

  /** Throws `LimitReached` when a file of this size no longer fits. */
  async requireRoom(tx: Reader, userId: string, bytes: number): Promise<void> {
    const used = await this.store.storageOf(tx, userId);
    if (used + bytes > mostStorage()) throw new LimitReached("storage", mostStorage(), used);
  }

  /** What the user sees of it. */
  async view(userId: string) {
    const { db } = this.prisma;
    const [used, storage] = await Promise.all([this.store.usedOn(db, userId, dayOf()), this.store.storageOf(db, userId)]);
    return {
      resetsAt: resetsAt().toISOString(),
      today: SHOWN.map((kind) => ({ kind, used: forPeople(kind, used[kind]), most: forPeople(kind, mostOf(kind)) })),
      storage: { usedMb: forPeople("storage", storage), mostMb: forPeople("storage", mostStorage()) },
    };
  }

  private async deleteOld(): Promise<void> {
    await this.store.deleteOld().catch((error) => this.logger.warn(`Could not delete old counts: ${String(error)}`));
  }
}
