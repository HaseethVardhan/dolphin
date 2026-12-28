import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { waitUntil } from "@prisma/compute";

import type { Models } from "../prisma/contract.d.ts";
import { changeForUser } from "../prisma/user-lock.ts";
import { PrismaService } from "../prisma.service.ts";
import { deliver, type Delivery, readReceipts, webPushKeys } from "./deliver.ts";
import { type Device, webKeysSchema } from "./device.ts";
import { MUTABLE, type Notification, type NotificationKind, NOTIFICATIONS, shorten } from "./notification.ts";

type DeviceRow = Models.public_PushToken;

/** More than anyone uses. The ones that were not opened for the longest time go first. */
const MOST_DEVICES = 20;
/** Every tab picks an id of its own, and so could a script. */
const MOST_OPEN = 20;
const WITHOUT_WORDS = "Open Dolphin to see it.";
/** The app says every 30 seconds that somebody looks at it. */
const HERE_FOR_MS = 45_000;
const LOOK_WHETHER_HERE_EVERY_MS = 3_000;
/** Who was there a moment ago still counts for what came in that moment. */
const FORGET_PRESENCE_AFTER_MS = 60 * 60_000;
/** Expo asks to wait this long, and forgets them after a day. */
const RECEIPT_AFTER_MS = 15 * 60_000;
const LOOK_FOR_RECEIPTS_EVERY_MS = 5 * 60_000;
const MOST_RECEIPTS = 1_000;

/** Tells users on all their devices what they should hear of while they do something else. */
@Injectable()
export class NotificationService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(NotificationService.name);
  private readonly underWay = new Set<Promise<void>>();
  private readonly shutdown = new AbortController();
  /** Lost when the server stops. A phone that is gone then shows with the next message. */
  private receipts: { id: string; deviceId: string; sentAt: number }[] = [];
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.checkReceipts(), LOOK_FOR_RECEIPTS_EVERY_MS);
    this.timer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    this.shutdown.abort();
    await this.whenDone();
  }

  /** What was begun by now has ended. */
  async whenDone(): Promise<void> {
    await Promise.all(this.underWay);
  }

  /** Nobody has to wait for it, and nothing fails when it does not get there. */
  tell(userId: string, notification: Notification): void {
    const work = this.send(userId, notification).catch((error) =>
      this.logger.warn(`Could not notify ${userId}: ${String(error)}`),
    );
    this.underWay.add(work);
    waitUntil(work);
    void work.finally(() => this.underWay.delete(work));
  }

  private async send(userId: string, notification: Notification): Promise<void> {
    const { kind } = notification;
    const profile = await this.prisma.db.orm.public.UserProfile.first({ id: userId });
    if (profile?.mutedNotifications.includes(kind)) return;
    if (NOTIFICATIONS[kind].onlyWhenAway && (await this.hasSeen(userId, new Date()))) return;
    const devices = await this.prisma.db.orm.public.PushToken.where({ userId }).all();
    const message = { ...notification, body: profile?.hidesWords ? WITHOUT_WORDS : shorten(notification.body) };
    await Promise.all(devices.map((device) => this.sendTo(device, message)));
  }

  /**
   * Whether the user has seen what came at this time. While Dolphin is open somewhere, this waits for them to touch it:
   * they may have walked away from a screen that is still on, and then nothing would ever tell them.
   */
  private async hasSeen(userId: string, cameAt: Date): Promise<boolean> {
    while (true) {
      const open = await this.prisma.db.orm.public.Presence.where({ userId })
        .where((row) => row.hereUntil.gt(cameAt))
        .all();
      if (open.some(({ usedAt }) => usedAt > cameAt)) return true;
      const isOpen = open.some(({ hereUntil }) => hereUntil.getTime() > Date.now());
      if (!isOpen || this.shutdown.signal.aborted) return false;
      await delay(LOOK_WHETHER_HERE_EVERY_MS, undefined, { signal: this.shutdown.signal }).catch(() => {});
    }
  }

  private async sendTo(row: DeviceRow, notification: Notification): Promise<Delivery["status"]> {
    const delivery = await deliver(toDevice(row), notification, this.shutdown.signal);
    if (delivery.status === "gone") await this.forgetGone(row.id);
    else if (delivery.status === "failed") {
      this.logger.warn(`Could not notify a device (${row.platform}): ${delivery.reason}`);
    } else if (delivery.receiptId) {
      this.receipts.push({ id: delivery.receiptId, deviceId: row.id, sentAt: Date.now() });
    }
    return delivery.status;
  }

  /** Only here does it show that the credentials for Apple or Google are missing or wrong. */
  async checkReceipts(now = Date.now()): Promise<void> {
    const due = this.receipts.filter(({ sentAt }) => now - sentAt >= RECEIPT_AFTER_MS).slice(0, MOST_RECEIPTS);
    if (due.length === 0) return;
    const taken = new Set(due);
    this.receipts = this.receipts.filter((receipt) => !taken.has(receipt));
    try {
      const answers = await readReceipts(due.map(({ id }) => id), this.shutdown.signal);
      for (const { id, deviceId } of due) {
        const error = answers.get(id)?.error;
        if (error === "DeviceNotRegistered") await this.forgetGone(deviceId);
        else if (error) this.logger.error(`Apple or Google did not take a notification: ${error}`);
      }
    } catch (error) {
      // Keep the batch so the next tick retries instead of dropping Expo receipts on a transient error.
      this.receipts = [...due, ...this.receipts].slice(0, MOST_RECEIPTS);
      this.logger.warn(`Could not read what became of ${due.length} notifications: ${String(error)}`);
    }
  }

  private async forgetGone(id: string): Promise<void> {
    await this.prisma.db.orm.public.PushToken.where({ id }).deleteAndCount();
  }

  async settings(userId: string): Promise<{ muted: string[]; hidesWords: boolean; webPushKey: string | null }> {
    const profile = await this.prisma.db.orm.public.UserProfile.first({ id: userId });
    return {
      muted: MUTABLE.filter((kind) => profile?.mutedNotifications.includes(kind)),
      hidesWords: profile?.hidesWords ?? false,
      webPushKey: webPushKeys()?.publicKey ?? null,
    };
  }

  async change(userId: string, kind: NotificationKind, isOn: boolean): Promise<void> {
    await changeForUser(this.prisma, userId, async ({ orm }) => {
      const profile = await orm.public.UserProfile.first({ id: userId });
      const others = (profile?.mutedNotifications ?? []).filter((muted) => muted !== kind);
      const mutedNotifications = isOn ? others : [...others, kind];
      await orm.public.UserProfile.upsert({ create: { id: userId, mutedNotifications }, update: { mutedNotifications } });
    });
  }

  /** Whether they only say that there is something. Reminders are often about health and money, and anyone can see a lock screen. */
  async hideWords(userId: string, hidesWords: boolean): Promise<void> {
    await this.prisma.db.orm.public.UserProfile.upsert({ create: { id: userId, hidesWords }, update: { hidesWords } });
  }

  /** The app says it again each time it is opened. A device that another user had now belongs to this one. */
  async addDevice(userId: string, device: Device): Promise<void> {
    const { PushToken } = this.prisma.db.orm.public;
    const values = { userId, platform: device.platform, webKeys: device.platform === "web" ? device.webKeys : null };
    await PushToken.upsert({
      create: { id: randomUUID(), token: device.token, ...values },
      update: values,
      conflictOn: ["token"],
    });
    const rows = await PushToken.where({ userId }).orderBy((row) => row.updatedAt.desc()).all();
    for (const { id } of rows.slice(MOST_DEVICES)) await this.forgetGone(id);
  }

  async removeDevice(userId: string, token: string): Promise<void> {
    await this.prisma.db.orm.public.PushToken.where({ userId, token }).deleteAndCount();
  }

  /** So that the user can see that it works. False when it could not be sent. */
  async test(userId: string, token: string): Promise<boolean> {
    const row = await this.prisma.db.orm.public.PushToken.first({ userId, token });
    if (!row) return false;
    const status = await this.sendTo(row, {
      kind: "reminders",
      title: "Notifications are on",
      body: "This is how Dolphin reaches you on this device.",
      url: "/settings",
      tag: "test",
    });
    return status === "sent";
  }

  /** Whether somebody looks at one open app or tab, and how long ago they touched it. */
  async setHere(userId: string, { id, isHere, idleMs }: { id: string; isHere: boolean; idleMs: number }): Promise<void> {
    const { Presence, UserProfile } = this.prisma.db.orm.public;
    // Another device goes on saying so for a while after its user has deleted everything.
    if (!(await UserProfile.first({ id: userId }))) return;
    const now = Date.now();
    const values = { userId, usedAt: new Date(now - idleMs), hereUntil: new Date(isHere ? now + HERE_FOR_MS : now) };
    await Presence.upsert({ create: { id, ...values }, update: values });
    const rows = await Presence.where({ userId }).orderBy((row) => row.hereUntil.desc()).all();
    const gone = rows.filter(({ hereUntil }, index) => index >= MOST_OPEN || hereUntil.getTime() < now - FORGET_PRESENCE_AFTER_MS);
    if (gone.length > 0) await Presence.where((row) => row.id.in(gone.map(({ id }) => id))).deleteAndCount();
  }
}

function toDevice({ platform, token, webKeys }: DeviceRow): Device {
  if (platform === "web") return { platform, token, webKeys: webKeysSchema.parse(webKeys) };
  return { platform: platform === "ios" ? "ios" : "android", token };
}
