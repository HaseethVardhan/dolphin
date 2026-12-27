import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";

import { PrismaService } from "../prisma.service.ts";

const LOOK_EVERY_MS = 60_000;

/**
 * Who has a good token and may still do nothing: an operator has blocked them, or their account is being deleted. A token
 * works for up to an hour after that, and nobody but us can say no to it.
 */
@Injectable()
export class LockedOut implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(LockedOut.name);
  private blocked = new Set<string>();
  private readonly leaving = new Set<string>();
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    this.timer = setInterval(() => void this.look(), LOOK_EVERY_MS);
    this.timer.unref();
    await this.look();
  }

  beforeApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** Why they may not come in, or null when they may. */
  whyOf(userId: string): "blocked" | "deleted" | null {
    if (this.leaving.has(userId)) return "deleted";
    return this.blocked.has(userId) ? "blocked" : null;
  }

  /** From now on, and not only from the next look on. */
  leave(userId: string): void {
    this.leaving.add(userId);
  }

  /** When the database does not answer, whoever was locked out stays so. */
  async look(): Promise<void> {
    const { orm } = this.prisma.db;
    try {
      const blocked = await orm.public.UserProfile.where((user) => user.blockedAt.isNotNull()).select("id").all();
      const leaving = await orm.public.AccountDeletion.where({ isAccount: true }).select("userId").all();
      this.blocked = new Set(blocked.map(({ id }) => id));
      for (const { userId } of leaving) this.leaving.add(userId);
    } catch (error) {
      this.logger.warn(`Could not look for who is locked out: ${String(error)}`);
    }
  }
}
