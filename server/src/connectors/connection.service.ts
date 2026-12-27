import { randomUUID } from "node:crypto";

import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";

import type { AuthenticatedUser } from "../auth/decorators/current-user.decorator.ts";
import { actionsOf, isAction } from "../approvals/policy.ts";
import { MemoryService } from "../memory/memory.service.ts";
import { PrismaService } from "../prisma.service.ts";
import type { Models } from "../prisma/contract.d.ts";
import { changeForUser, type Orm } from "../prisma/user-lock.ts";
import { CONNECTOR_IDS, type ConnectorId, CONNECTORS, GOOGLE_MAPS_ENABLED, isGoogle, isUnique } from "./catalog.ts";
import { ComposioService } from "./composio.service.ts";
import { ConnectorError } from "./connector-error.ts";
import { CalendarClient } from "./calendar/calendar-client.ts";
import { DocsClient } from "./docs/docs-client.ts";
import { DriveClient } from "./drive/drive-client.ts";
import { GithubClient } from "./github/github-client.ts";
import { GmailClient } from "./gmail/gmail-client.ts";
import { LinkedinClient } from "./linkedin/linkedin-client.ts";
import { MapsClient } from "./maps/maps-client.ts";
import { SheetsClient } from "./sheets/sheets-client.ts";
import { isDevelopment, withQuery } from "./return-url.ts";

/** Composio gives the user 10 minutes, and we leave some for the way back. */
const ATTEMPT_LASTS_MS = 15 * 60_000;
const MOST_ATTEMPTS = 10;
/** The user waits for the list, and it can be shown without this. */
const CHECK_MS = 3_000;

export type ConnectionRow = Models.public_ConnectorConnection;

/** What the app shows of an app that can be connected. */
export interface Connector {
  id: ConnectorId;
  name: string;
  status: "unavailable" | "not_connected" | "active" | "reconnect";
  account: string | null;
  newMailAlerts: boolean;
  /** The kinds of things that Dolphin asks about here, and which of them the user allows for good. */
  actions: { id: string; label: string; isAlwaysApproved: boolean }[];
}

/** How the user comes back: with our own attempt, or with the proof that Composio gives when it is set up to. */
export type Return = { attempt: string } | { sessionUri: string };

@Injectable()
export class ConnectionService implements OnModuleInit {
  private readonly logger = new Logger(ConnectionService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ComposioService) private readonly composio: ComposioService,
    @Inject(GmailClient) private readonly gmail: GmailClient,
    @Inject(CalendarClient) private readonly calendar: CalendarClient,
    @Inject(DriveClient) private readonly drive: DriveClient,
    @Inject(DocsClient) private readonly docs: DocsClient,
    @Inject(SheetsClient) private readonly sheets: SheetsClient,
    @Inject(MapsClient) private readonly maps: MapsClient,
    @Inject(GithubClient) private readonly github: GithubClient,
    @Inject(LinkedinClient) private readonly linkedin: LinkedinClient,
    @Inject(MemoryService) private readonly memory: MemoryService,
  ) {}

  onModuleInit(): void {
    this.memory.beforeDeletion((userId) => this.disconnectAll(userId));
  }

  async list(userId: string): Promise<Connector[]> {
    const rows = await this.prisma.db.orm.public.ConnectorConnection.where({ userId }).all();
    return Promise.all(
      CONNECTOR_IDS.map(async (id) => {
        const row = rows.find(({ connectorId }) => connectorId === id);
        return this.toConnector(id, row && (await this.refresh(row)));
      }),
    );
  }

  /** The address where the user agrees. */
  async start(userId: string, id: ConnectorId, returnUrl: string): Promise<string> {
    if ((await this.find(userId, id))?.status === "active") {
      throw new ConnectorError("not_allowed", `${CONNECTORS[id].name} is already connected.`);
    }
    const { ConnectionAttempt } = this.prisma.db.orm.public;
    const now = new Date();
    const past = await ConnectionAttempt.where({ userId }).where((a) => a.expiresAt.lt(now)).all();
    this.discard(userId, past);
    // Those that are over can still be there, because nobody waits until they are removed.
    const open = await ConnectionAttempt.where({ userId })
      .where((a) => a.expiresAt.gte(now))
      .aggregate((all) => ({ count: all.count() }));
    if (open.count >= MOST_ATTEMPTS) {
      throw new ConnectorError("busy", "That was tried many times just now. Wait a few minutes.");
    }

    const attempt = randomUUID();
    const { url, accountId } = await this.composio.startLink(
      userId,
      CONNECTORS[id].toolkit,
      withQuery(returnUrl, { attempt }),
    );
    await ConnectionAttempt.create({
      id: attempt,
      userId,
      connectorId: id,
      vendorConnectionId: accountId,
      expiresAt: new Date(Date.now() + ATTEMPT_LASTS_MS),
    });
    return url;
  }

  /** Can be called again, because the user can reload the page that they come back to. */
  async complete(user: AuthenticatedUser, from: Return): Promise<Connector> {
    const attempt = await this.attemptOf(user.id, from);
    const id = attempt.connectorId as ConnectorId;
    if (!GOOGLE_MAPS_ENABLED && id === "google_maps") {
      throw new ConnectorError("not_found", "This connector is not available.");
    }
    const accountId = attempt.vendorConnectionId;
    const { name } = CONNECTORS[id];

    const before = await this.find(user.id, id);
    if (before?.vendorConnectionId === accountId) return this.toConnector(id, before);
    if (attempt.expiresAt < new Date()) {
      throw new ConnectorError("not_finished", "That took too long. Connect it again.");
    }
    if (!(await this.composio.waitUntilActive(accountId))) {
      throw new ConnectorError(
        "not_finished",
        `${name} was not connected. Try again, and allow what ${isGoogle(id) ? "Google" : name} asks.`,
      );
    }

    const account = await this.accountOf(id, user, accountId);
    const hasVerifiedEmail = id === "gmail" || id === "google_calendar" || id === "google_drive";
    if (!("sessionUri" in from) && !isDevelopment() && (!hasVerifiedEmail || !isSame(account, user.email))) {
      // Whoever opened the page agreed, and that can be someone who was sent the link. Only `sessionUri`
      // proves that it was this user. An address that is already theirs proves it as well.
      await this.composio.forget(accountId);
      if (hasVerifiedEmail) this.logger.warn("Refused an account with another address than the user's, because it came without a proof from Composio");
      else this.logger.error(`Nobody can connect ${name} before OAuth user verification is set up in Composio. See GMAIL_SETUP.md`);
      throw new ConnectorError(
        "not_allowed",
        hasVerifiedEmail
          ? `For your safety, connect the address you sign in to Dolphin with${user.email ? `, ${user.email}` : ""}.`
          : `${name} cannot be connected yet. We are working on it.`,
      );
    }

    // What the user allowed was for the account that they knew.
    const isSameAccount = before?.externalAccount === account && isUnique(id, account);
    const row = await this.save(user.id, id, accountId, account, isSameAccount ? [...before.alwaysApproved] : []);
    if (before) await this.composio.forget(before.vendorConnectionId).catch(() => {});
    const { ConnectionAttempt } = this.prisma.db.orm.public;
    this.discard(user.id, await ConnectionAttempt.where({ userId: user.id, connectorId: id }).all());
    return this.toConnector(id, row);
  }

  async setNewMailAlerts(userId: string, id: ConnectorId, newMailAlerts: boolean): Promise<Connector> {
    if (id !== "gmail") throw new ConnectorError("not_allowed", `${CONNECTORS[id].name} does not support new mail alerts.`);
    const isFound = await this.prisma.db.orm.public.ConnectorConnection.where({ userId, connectorId: id }).updateAndCount({
      newMailAlerts,
      // What came before they were turned on is not news.
      mailCheckedAt: newMailAlerts ? new Date() : null,
      mailTriedAt: newMailAlerts ? new Date() : null,
    });
    if (!isFound) throw new ConnectorError("not_connected", `${CONNECTORS[id].name} is not connected.`);
    return this.toConnector(id, await this.find(userId, id));
  }

  /** Lets Dolphin do one kind of thing without asking, or has it ask again. */
  async setAlwaysApproved(userId: string, id: ConnectorId, action: string, isOn: boolean): Promise<Connector> {
    if (!isAction(id, action)) throw new ConnectorError("invalid", `${CONNECTORS[id].name} has nothing like that to approve.`);
    const row = await changeForUser(this.prisma, userId, (tx) => allowAlways(tx, { userId, connectorId: id }, action, isOn));
    if (!row) throw new ConnectorError("not_connected", `${CONNECTORS[id].name} is not connected.`);
    return this.toConnector(id, row);
  }

  /** The row goes last. When Composio cannot be reached, the user sees that it is still connected. */
  async disconnect(userId: string, id: ConnectorId): Promise<{ isRevoked: boolean }> {
    const row = await this.find(userId, id);
    if (!row) return { isRevoked: true };
    const isRevoked = (await this.sharesSignIn(row)) || (await this.composio.revoke(row.vendorConnectionId).catch(() => false));
    await this.composio.forget(row.vendorConnectionId);
    await this.prisma.db.orm.public.ConnectorConnection.where({ id: row.id }).deleteAndCount();
    return { isRevoked };
  }

  /** Taking one app of Google off the list there takes off all of them, so that is only done with the last one. */
  private async sharesSignIn({ userId, connectorId }: ConnectionRow): Promise<boolean> {
    if (!isGoogle(connectorId)) return false;
    const rows = await this.prisma.db.orm.public.ConnectorConnection.where({ userId, status: "active" }).all();
    return rows.some((row) => row.connectorId !== connectorId && isGoogle(row.connectorId));
  }

  /**
   * Lets go of all apps of a user who wants everything deleted. Nothing can use them any more once this is done. What
   * Composio still has to forget is written down in the same moment, and `forgetFor` does that until it has worked.
   */
  disconnectAll(userId: string): Promise<void> {
    return changeForUser(this.prisma, userId, async ({ orm }) => {
      const { AccountDeletion, AuditLogEntry, ConnectionAttempt, ConnectorConnection } = orm.public;
      const rows = [...(await ConnectorConnection.where({ userId }).all()), ...(await ConnectionAttempt.where({ userId }).all())];
      const before = await AccountDeletion.first({ userId });
      const vendorConnectionIds = [...new Set([...(before?.vendorConnectionIds ?? []), ...rows.map((row) => row.vendorConnectionId)])];
      if (vendorConnectionIds.length > 0) {
        const still = { vendorConnectionIds, tryAt: new Date(), doneAt: null };
        await AccountDeletion.upsert({ create: { userId, isAccount: false, ...still }, update: still, conflictOn: ["userId"] });
      }
      await ConnectorConnection.where({ userId }).deleteAll();
      await ConnectionAttempt.where({ userId }).deleteAll();
      await AuditLogEntry.where({ userId }).deleteAll();
    });
  }

  /** Has Google and Composio forget an account of somebody who has deleted everything. Throws when that has to be tried again. */
  async forgetFor(vendorConnectionId: string): Promise<void> {
    await this.composio.revoke(vendorConnectionId).catch(() => false);
    await this.composio.forget(vendorConnectionId);
  }

  async find(userId: string, id: ConnectorId): Promise<ConnectionRow | undefined> {
    return (await this.prisma.db.orm.public.ConnectorConnection.first({ userId, connectorId: id })) ?? undefined;
  }

  /** Not when it was connected again in the meantime: then it is about the account before. */
  async markEnded({ id, vendorConnectionId }: ConnectionRow): Promise<void> {
    await this.prisma.db.orm.public.ConnectorConnection.where({ id, vendorConnectionId }).updateAndCount({
      status: "reconnect",
    });
  }

  /**
   * Tries that came to nothing. The user can have agreed to one and never come back, so its account goes too.
   * Only those that this server began: another one can use the same project at Composio. Nobody waits for it.
   */
  private discard(userId: string, attempts: Models.public_ConnectionAttempt[]): void {
    const isUsed = async (accountId: string) =>
      (await this.prisma.db.orm.public.ConnectorConnection.first({ userId, vendorConnectionId: accountId })) !== null;
    void (async () => {
      for (const { id, vendorConnectionId } of attempts) {
        if (await isUsed(vendorConnectionId)) continue;
        await this.composio.forget(vendorConnectionId);
        await this.prisma.db.orm.public.ConnectionAttempt.where({ id }).deleteAndCount();
      }
    })().catch(() => this.logger.warn("Could not remove all that is left of earlier tries"));
  }

  private async refresh(row: ConnectionRow): Promise<ConnectionRow> {
    if (row.status !== "active") return row;
    const state = await this.composio.stateOf(row.vendorConnectionId, CHECK_MS).catch(() => "active");
    if (state !== "ended") return row;
    await this.markEnded(row);
    return { ...row, status: "reconnect" };
  }

  private async attemptOf(userId: string, from: Return): Promise<Models.public_ConnectionAttempt> {
    const { ConnectionAttempt } = this.prisma.db.orm.public;
    const attempt =
      "sessionUri" in from
        ? await this.attemptProvenBy(userId, from.sessionUri)
        : await ConnectionAttempt.first({ userId, id: from.attempt });
    if (!attempt) throw new ConnectorError("not_found", "This was not started here. Connect it again.");
    return attempt;
  }

  private async attemptProvenBy(userId: string, sessionUri: string): Promise<Models.public_ConnectionAttempt | null> {
    const { ConnectionAttempt, ConnectorConnection } = this.prisma.db.orm.public;
    try {
      return await ConnectionAttempt.first({
        userId,
        vendorConnectionId: await this.composio.completeAuth(userId, sessionUri),
      });
    } catch (error) {
      // A proof is good for one time. When the page is loaded again, what it was for is there already.
      const rows = await ConnectorConnection.where({ userId, status: "active" }).all();
      for (const { vendorConnectionId } of rows) {
        const attempt = await ConnectionAttempt.first({ userId, vendorConnectionId });
        if (attempt && attempt.expiresAt > new Date()) return attempt;
      }
      throw error;
    }
  }

  private async accountOf(id: ConnectorId, user: AuthenticatedUser, accountId: string): Promise<string> {
    switch (id) {
      case "gmail":
        return this.gmail.accountOf({ userId: user.id, accountId });
      case "google_calendar":
        return this.calendar.accountOf({ userId: user.id, accountId });
      case "google_drive":
        return this.drive.accountOf({ userId: user.id, accountId });
      // These two do not say whose they are, and the address of Drive could be another one.
      case "google_docs":
        await this.docs.verify({ userId: user.id, accountId });
        return CONNECTORS[id].name;
      case "google_sheets":
        await this.sheets.verify({ userId: user.id, accountId });
        return CONNECTORS[id].name;
      case "google_maps": {
        await this.maps.verify({ userId: user.id, accountId });
        return "Google Maps";
      }
      case "github":
        return this.github.accountOf({ userId: user.id, accountId });
      case "linkedin":
        return this.linkedin.accountOf({ userId: user.id, accountId });
    }
  }

  private async save(userId: string, id: ConnectorId, accountId: string, account: string, alwaysApproved: string[]): Promise<ConnectionRow> {
    const { ConnectorConnection } = this.prisma.db.orm.public;
    const values = { vendorConnectionId: accountId, externalAccount: account, status: "active", alwaysApproved };
    await ConnectorConnection.upsert({
      create: { id: randomUUID(), userId, connectorId: id, ...values },
      update: values,
      conflictOn: ["userId", "connectorId"],
    });
    const row = await this.find(userId, id);
    if (!row) throw new ConnectorError("not_finished", "It was disconnected in the meantime.");
    return row;
  }

  private toConnector(id: ConnectorId, row?: ConnectionRow): Connector {
    const { name } = CONNECTORS[id];
    if (!row) {
      const status = this.composio.isConfigured() ? "not_connected" : "unavailable";
      return { id, name, status, account: null, newMailAlerts: false, actions: actionsOf(id, []) };
    }
    const status = row.status === "active" ? "active" : "reconnect";
    return {
      id,
      name,
      status,
      account: row.externalAccount,
      newMailAlerts: row.newMailAlerts,
      actions: actionsOf(id, row.alwaysApproved),
    };
  }
}

/**
 * Notes what the user allows for good, or no longer does, and that they said so. Call it with the lock of the user,
 * or two changes at the same time could lose one. Null when the app is not connected.
 */
export async function allowAlways(
  { orm }: Orm,
  connection: { userId: string; connectorId: ConnectorId; id?: string },
  action: string,
  isOn: boolean,
): Promise<ConnectionRow | null> {
  const row = await orm.public.ConnectorConnection.first(connection);
  if (!row || row.alwaysApproved.includes(action) === isOn) return row;
  const alwaysApproved = isOn ? [...row.alwaysApproved, action] : row.alwaysApproved.filter((other) => other !== action);
  await orm.public.AuditLogEntry.create({
    id: randomUUID(),
    userId: row.userId,
    connectionId: row.id,
    connectorId: row.connectorId,
    action: isOn ? "always_approve" : "ask_again",
    targetIds: [action],
    result: "completed",
  });
  return orm.public.ConnectorConnection.where({ id: row.id }).updateFirst({ alwaysApproved });
}

function isSame(account: string, email: string | null): boolean {
  return email !== null && account.toLowerCase() === email.toLowerCase();
}
