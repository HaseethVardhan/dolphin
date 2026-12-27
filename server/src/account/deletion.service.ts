import {
  type BeforeApplicationShutdown,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { waitUntil } from "@prisma/compute";

import { LockedOut } from "../auth/locked-out.ts";
import { ComposioService } from "../connectors/composio.service.ts";
import { MemoryService } from "../memory/memory.service.ts";
import { PineconeService } from "../memory/pinecone.service.ts";
import { PrismaService } from "../prisma.service.ts";
import type { Models } from "../prisma/contract.d.ts";
import { changeForUser } from "../prisma/user-lock.ts";
import { canDeleteSignIns, deleteSignIn } from "./sign-in.ts";

type Row = Models.public_AccountDeletion;

const LOOK_EVERY_MS = 60_000;
/** It doubles each time. */
const AGAIN_AFTER_MS = 60_000;
const LONGEST_AGAIN_MS = 6 * 60 * 60_000;
/** An operator has to hear of it after this. */
const MANY_TRIES = 6;
const MOST_AT_ONCE = 20;
/** A token works for up to an hour after the sign-in is gone, and `LockedOut` goes by the row. */
const KEEP_MS = 24 * 60 * 60_000;

/**
 * Deletes everything of a user. What Postgres has goes at once, and then nothing of it can be read any more. What other
 * services have goes after that, and is tried until it has worked: a service that is away must not keep anybody here.
 */
@Injectable()
export class DeletionService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(DeletionService.name);
  private readonly underWay = new Map<string, Promise<void>>();
  /** Those whose index is empty, so that it is not emptied again while something else is still tried. */
  private readonly emptied = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private isStopping = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MemoryService) private readonly memory: MemoryService,
    @Inject(PineconeService) private readonly pinecone: PineconeService,
    @Inject(LockedOut) private readonly lockedOut: LockedOut,
    @Inject(ModuleRef) private readonly modules: ModuleRef,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.look(), LOOK_EVERY_MS);
    this.timer.unref();
  }

  /** The next server goes on with what is not done. */
  beforeApplicationShutdown(): void {
    this.isStopping = true;
    clearInterval(this.timer);
  }

  /** All that Dolphin has of them. They can go on with a new and empty Dolphin. */
  async deleteData(userId: string): Promise<void> {
    await this.memory.deleteAccountData(userId);
    this.finishSoon(userId);
  }

  /** Their sign-in too. */
  async deleteAccount(userId: string): Promise<void> {
    if (!canDeleteSignIns()) {
      const message = "Accounts cannot be deleted right now. Try again later. You can delete your data in the meantime.";
      throw new ServiceUnavailableException({ statusCode: HttpStatus.SERVICE_UNAVAILABLE, code: "unavailable", message });
    }
    const again = { isAccount: true, tries: 0, tryAt: new Date(Date.now() + AGAIN_AFTER_MS), doneAt: null };
    await this.prisma.db.orm.public.AccountDeletion.upsert({ create: { userId, ...again }, update: again });
    // From here on it is certain, whatever fails or stops now. They are out, so nothing of theirs can be read.
    this.lockedOut.leave(userId);
    await this.memory.deleteAccountData(userId).catch((error) => this.warn(userId, "the data", error));
    this.finishSoon(userId);
  }

  /** Goes on with all that is left, and forgets who is done for a day. */
  async look(now = new Date()): Promise<void> {
    if (this.isStopping) return;
    try {
      const { AccountDeletion } = this.prisma.db.orm.public;
      await AccountDeletion.where((d) => d.doneAt.lt(new Date(now.getTime() - KEEP_MS))).deleteAndCount();
      const due = await AccountDeletion.where((d) => d.doneAt.isNull())
        .where((d) => d.tryAt.lte(now))
        .orderBy((d) => d.tryAt.asc())
        .limit(MOST_AT_ONCE)
        .all();
      await Promise.all(due.map((row) => this.finish(row.userId)));
    } catch (error) {
      this.logger.warn(`Could not look for what is left to delete: ${String(error)}`);
    }
  }

  /** What is being done now has ended. */
  async whenDone(): Promise<void> {
    await Promise.all(this.underWay.values());
  }

  private finishSoon(userId: string): void {
    waitUntil(this.finish(userId));
  }

  private finish(userId: string): Promise<void> {
    const before = this.underWay.get(userId);
    if (before) return before;
    const work = this.finishNow(userId)
      .catch((error) => this.warn(userId, "the rest", error))
      .finally(() => this.underWay.delete(userId));
    this.underWay.set(userId, work);
    return work;
  }

  private async finishNow(userId: string): Promise<void> {
    const row = await this.take(userId);
    if (!row) return;
    // Something may not have worked the first time, or was on its way to be saved.
    if (row.isAccount) await this.memory.deleteAccountData(userId);
    const done = await Promise.all([
      this.isDone(row, "the index", () => this.emptyIndex(row)),
      this.isDone(row, "the connected apps", () => this.forgetConnections(userId)),
      ...(row.isAccount ? [this.isDone(row, "the sign-in", () => deleteSignIn(userId))] : []),
    ]);
    if (done.includes(false)) return;
    await this.prisma.db.orm.public.AccountDeletion.where({ userId }).updateAndCount({ doneAt: new Date() });
    this.logger.log(`Nothing is left of ${userId}`);
  }

  /** Has it to itself until the next try, which waits longer each time. Null when there is nothing to do. */
  private async take(userId: string): Promise<Row | null> {
    const { AccountDeletion } = this.prisma.db.orm.public;
    const row = await AccountDeletion.where({ userId }).where((d) => d.doneAt.isNull()).first();
    if (!row) return null;
    const tryAt = new Date(Date.now() + Math.min(AGAIN_AFTER_MS * 2 ** row.tries, LONGEST_AGAIN_MS));
    return AccountDeletion.where({ userId, tries: row.tries }).updateFirst({ tries: row.tries + 1, tryAt });
  }

  private async isDone(row: Row, what: string, work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error) {
      if (row.tries >= MANY_TRIES) this.logger.error(`After ${row.tries} tries ${what} of ${row.userId} is still not deleted: ${String(error)}`);
      else this.warn(row.userId, what, error);
      return false;
    }
  }

  private async emptyIndex({ userId, createdAt, isAccount }: Row): Promise<void> {
    const key = `${userId} ${createdAt.toISOString()}`;
    if (this.emptied.has(key)) return;
    if (!(await this.pinecone.deleteUserNamespace(userId))) throw new Error("Pinecone still has it");
    this.emptied.add(key);
    // Who only wanted their data deleted may have gone on meanwhile, and what is new was in there too.
    if (!isAccount) await this.memory.indexAgain(userId);
  }

  private async forgetConnections(userId: string): Promise<void> {
    const { vendorConnectionIds = [] } = (await this.prisma.db.orm.public.AccountDeletion.first({ userId })) ?? {};
    const results = await Promise.allSettled(vendorConnectionIds.map((id) => this.forgetConnection(userId, id)));
    const failed = results.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
  }

  private async forgetConnection(userId: string, id: string): Promise<void> {
    // Looked up here, because the module of the apps needs the one of the memories, and not the other way round.
    const composio = this.modules.get(ComposioService, { strict: false });
    // Google and the others also list it. That it cannot be taken off there must not stop us.
    await composio.revoke(id).catch(() => false);
    await composio.forget(id);
    await changeForUser(this.prisma, userId, async ({ orm }) => {
      const row = await orm.public.AccountDeletion.first({ userId });
      const vendorConnectionIds = row?.vendorConnectionIds.filter((other) => other !== id) ?? [];
      await orm.public.AccountDeletion.where({ userId }).updateAndCount({ vendorConnectionIds });
    });
  }

  private warn(userId: string, what: string, error: unknown): void {
    this.logger.warn(`Could not delete ${what} of ${userId} yet, and will try again: ${String(error)}`);
  }
}
