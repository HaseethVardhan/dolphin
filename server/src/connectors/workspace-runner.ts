import { randomUUID } from "node:crypto";

import type { Logger } from "@nestjs/common";

import type { PrismaService } from "../prisma.service.ts";
import { uuidOf } from "../uuid-of.ts";
import type { ConnectorId } from "./catalog.ts";
import type { ConnectionRow, ConnectionService } from "./connection.service.ts";
import { ConnectorError } from "./connector-error.ts";
import { stripNoise, targetIdOf, uncertainChange } from "./workspace-helpers.ts";

export interface WorkspaceReplyInfo {
  /** What the user asked for. Duplicate retries of the same create do not make a second item. */
  requestId: string;
  signal: AbortSignal;
  /** Called before the model reads or writes external data, so nothing from it goes into memory. */
  onUse: (connectionId: string) => Promise<void>;
  /** Set when the user has agreed to exactly this, so it is done even when something like it was done before. */
  approval?: { id: string };
}

const ALREADY_DONE = {
  status: "already_done",
  note: "This was already created for this message of the user, so nothing new was created.",
};

/** Shared execution wrapper for Google Drive, Docs, and Sheets: memory tagging, audit logging, and idempotency. */
export function createWorkspaceRunner(opts: {
  connectorId: ConnectorId;
  serviceName: string;
  prisma: PrismaService;
  connections: ConnectionService;
  logger: Logger;
  row: ConnectionRow;
  info: WorkspaceReplyInfo;
}) {
  const { connectorId, serviceName, prisma, connections, logger, row, info } = opts;
  let isMarked = false;

  const use = async <T>(work: () => Promise<T>): Promise<T> => {
    if (!isMarked) await info.onUse(row.id);
    isMarked = true;
    try {
      return await work();
    } catch (error) {
      if (error instanceof ConnectorError && error.reason === "reconnect") await connections.markEnded(row);
      throw error;
    }
  };

  const read = <T>(work: () => Promise<T>) => use(async () => stripNoise(await work()));

  const write = (action: string, targetIds: string[], work: () => Promise<unknown>) =>
    use(async () => {
      info.signal.throwIfAborted();
      try {
        const raw = await work();
        const cleaned = stripNoise(raw);
        await prisma.db.orm.public.AuditLogEntry.create({
          id: randomUUID(),
          userId: row.userId,
          connectionId: row.id,
          connectorId,
          action,
          targetIds,
          result: "completed",
        }).catch(() => logger.warn(`${serviceName} ${action} succeeded, but audit log could not be written`));
        return typeof cleaned === "object" && cleaned !== null && !Array.isArray(cleaned)
          ? { status: "done", ...cleaned }
          : { status: "done", data: cleaned };
      } catch (error) {
        const isUncertain = !(error instanceof ConnectorError) || error.reason === "uncertain";
        await prisma.db.orm.public.AuditLogEntry.create({
          id: randomUUID(),
          userId: row.userId,
          connectionId: row.id,
          connectorId,
          action,
          targetIds,
          result: isUncertain ? "uncertain" : "failed",
        }).catch(() => {});
        if (isUncertain) throw uncertainChange(serviceName, error);
        throw error;
      }
    });

  const createOnce = (action: string, about: string, work: () => Promise<unknown>) =>
    use(async () => {
      info.signal.throwIfAborted();
      const { AuditLogEntry } = prisma.db.orm.public;
      const entry = { userId: row.userId, connectionId: row.id, connectorId, action, targetIds: [], result: "started" };
      let id = uuidOf(JSON.stringify([connectorId, info.requestId, action, about]));
      let isOurs = await takeEntry(prisma, id, entry);
      if (!isOurs && info.approval) {
        id = uuidOf(JSON.stringify([connectorId, info.approval.id]));
        isOurs = await takeEntry(prisma, id, entry);
      }
      if (!isOurs) {
        const before = await AuditLogEntry.first({ id });
        if (before?.result === "completed") return ALREADY_DONE;
        throw uncertainChange(serviceName);
      }
      try {
        const cleaned = stripNoise(await work());
        const targetId = targetIdOf(cleaned);
        await AuditLogEntry.where({ id })
          .updateAndCount({ result: "completed", targetIds: targetId ? [targetId] : [] })
          .catch(() => logger.warn(`${serviceName} ${action} succeeded, but the log could not be updated`));
        return typeof cleaned === "object" && cleaned !== null && !Array.isArray(cleaned)
          ? { status: "created", ...cleaned }
          : { status: "created", data: cleaned };
      } catch (error) {
        const isUncertain = !(error instanceof ConnectorError) || error.reason === "uncertain";
        await AuditLogEntry.where({ id })
          .updateAndCount({ result: isUncertain ? "uncertain" : "failed" })
          .catch(() => {});
        if (isUncertain) throw uncertainChange(serviceName, error);
        throw error;
      }
    });

  return { use, read, write, createOnce };
}

/** Takes a place in the log before something is done. False when it is taken. One that failed for sure can be tried again. */
export async function takeEntry(
  prisma: PrismaService,
  id: string,
  entry: {
    userId: string;
    connectionId: string;
    connectorId: string;
    action: string;
    targetIds: string[];
    result: string;
  },
): Promise<boolean> {
  const { AuditLogEntry } = prisma.db.orm.public;
  try {
    await AuditLogEntry.create({ id, ...entry });
    return true;
  } catch (error) {
    if (!(await AuditLogEntry.first({ id }))) throw error;
    return (await AuditLogEntry.where({ id, result: "failed" }).updateAndCount({ result: "started" })) > 0;
  }
}

export function idsOf(input: Record<string, unknown>, ...keys: string[]): string[] {
  return keys.flatMap((key) => {
    const value = input[key];
    return typeof value === "string" && value.trim() ? [value.trim()] : [];
  });
}

export function aboutKey(input: Record<string, unknown>, ...keys: string[]): string {
  return JSON.stringify(keys.map((key) => input[key] ?? ""));
}
