import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { or } from "@prisma/orm-postgres/orm-client";
import { z } from "zod";

import { NotificationService } from "../../notifications/notification.service.ts";
import { PrismaService } from "../../prisma.service.ts";
import { type ConnectionRow, ConnectionService } from "../connection.service.ts";
import { ConnectorError } from "../connector-error.ts";
import { GmailClient } from "./gmail-client.ts";

const LOOK_EVERY_MS = 60_000;
const MOST_IN_A_MINUTE = 20;
const AT_ONCE = 4;
const MOST_COUNTED = 10;
/** Nobody wants to hear of mail at night. What came in then is told in the morning. */
const QUIET_FROM = 23;
const QUIET_UNTIL = 7;

/** Each look is a call at Composio, which counts them for all users together. */
function lookEveryMs(): number {
  return z.coerce.number().min(5).catch(60).parse(process.env.MAIL_CHECK_MINUTES?.trim() || undefined) * 60_000;
}

function isQuiet(now: Date, timeZone: string): boolean {
  const hour = Number(now.toLocaleString("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }));
  return hour >= QUIET_FROM || hour < QUIET_UNTIL;
}

/** Tells users who want it that important mail has come. It only reads, and says nothing of what is in it. */
@Injectable()
export class NewMailService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(NewMailService.name);
  private timer: NodeJS.Timeout | undefined;
  private isLooking = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(GmailClient) private readonly gmail: GmailClient,
    @Inject(NotificationService) private readonly notifications: NotificationService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.look(), LOOK_EVERY_MS);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async look(now = new Date()): Promise<void> {
    if (this.isLooking) return;
    this.isLooking = true;
    try {
      const before = new Date(now.getTime() - lookEveryMs());
      const due = await this.prisma.db.orm.public.ConnectorConnection.where({ status: "active", newMailAlerts: true })
        .where((row) => or(row.mailTriedAt.isNull(), row.mailTriedAt.lt(before)))
        // Whoever has waited longest, or those that always fail would take the places of the others.
        .orderBy((row) => row.mailTriedAt.asc())
        .limit(MOST_IN_A_MINUTE)
        .all();
      while (due.length > 0) await Promise.all(due.splice(0, AT_ONCE).map((row) => this.lookFor(row, now)));
    } catch (error) {
      this.logger.warn(`Could not look for new mail: ${error instanceof Error ? error.message : "unknown"}`);
    } finally {
      this.isLooking = false;
    }
  }

  private async lookFor(row: ConnectionRow, now: Date): Promise<void> {
    // Whichever server is first has the user to itself, so nobody hears of a mail twice.
    const isOurs = await this.prisma.db.orm.public.ConnectorConnection.where({ id: row.id, mailTriedAt: row.mailTriedAt })
      .updateAndCount({ mailTriedAt: now });
    if (!isOurs) return;
    const since = row.mailCheckedAt ?? now;
    try {
      const user = await this.prisma.db.orm.public.UserProfile.first({ id: row.userId });
      if (isQuiet(now, user?.timezone ?? "Asia/Kolkata")) return;
      // There is no device to tell, and each look counts at Composio.
      if (!(await this.prisma.db.orm.public.PushToken.first({ userId: row.userId }))) return void (await this.note(row, now));
      const count = await this.gmail.count(
        { userId: row.userId, accountId: row.vendorConnectionId, isOurs: true },
        `in:inbox is:unread is:important after:${Math.floor(since.getTime() / 1000)}`,
        MOST_COUNTED,
      );
      await this.note(row, now);
      if (count === 0) return;
      // The user may have turned them off, or disconnected it, while Gmail took its time.
      if (!(await this.prisma.db.orm.public.ConnectorConnection.first({ id: row.id, newMailAlerts: true }))) return;
      const what = count === 1 ? "One important mail" : `${count === MOST_COUNTED ? "Many" : count} important mails`;
      this.notifications.tell(row.userId, {
        kind: "mail",
        title: "New in Gmail",
        body: `${what} came in. Ask Dolphin what ${count === 1 ? "it says" : "they say"}.`,
        url: "/chat",
        tag: "mail",
      });
    } catch (error) {
      if (error instanceof ConnectorError && error.reason === "reconnect") return this.connections.markEnded(row);
      // What came in since the last time is still news the next time.
      this.logger.warn(`Could not look for new mail: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }

  private note(row: ConnectionRow, now: Date): Promise<number> {
    return this.prisma.db.orm.public.ConnectorConnection.where({ id: row.id }).updateAndCount({ mailCheckedAt: now });
  }
}
