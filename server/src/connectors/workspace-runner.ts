import { randomUUID } from "node:crypto";

import type { Logger } from "@nestjs/common";

import type { PrismaService } from "../prisma.service.ts";
import { uuidOf } from "../uuid-of.ts";
import type { ConnectorId } from "./catalog.ts";
import type { ConnectionRow, ConnectionService } from "./connection.service.ts";
import { ConnectorError } from "./connector-error.ts";
import type { ReplyInfo } from "./reply-info.ts";
import { stripNoise, targetIdOf, uncertainChange } from "./workspace-helpers.ts";

const ALREADY_DONE = {
  status: "already_done",
  note: "This was already done for this message of the user, so nothing was done now.",
};

/** What all apps but Gmail share: keeps what they give out of memory, notes each change, and does nothing twice. */
export function createWorkspaceRunner(opts: {
  connectorId: ConnectorId;
  serviceName: string;
  prisma: PrismaService;
  connections: ConnectionService;
  logger: Logger;
  row: ConnectionRow;
  info: ReplyInfo;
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

  /** What this run has asked for so far, to tell another one from the same once more. */
  const asked = new Map<string, string[]>();
  const placeOf = (about: string, what: string | null): number => {
    const before = asked.get(about) ?? [];
    const known = what === null ? -1 : before.indexOf(what);
    if (known !== -1) return known;
    asked.set(about, [...before, what ?? ""]);
    return before.length;
  };

  const idOf = (action: string, about: string, nth: number) =>
    uuidOf(JSON.stringify([connectorId, info.requestId, action, nth === 0 ? about : `${about} ${nth}`]));
  const idOfApproval = ({ id }: { id: string }) => uuidOf(JSON.stringify([connectorId, id]));

  /**
   * A reply that is paused, written again or taken over by another server asks for the same again. Its place in the log is
   * taken before it is done, and nothing is done when all of `ids` are taken.
   */
  const once = (action: string, ids: string[], targetIds: string[], status: "created" | "done", work: () => Promise<unknown>) =>
    use(async () => {
      info.signal.throwIfAborted();
      const { AuditLogEntry } = prisma.db.orm.public;
      const entry = { userId: row.userId, connectionId: row.id, connectorId, action, targetIds, result: "started" };
      let id = "";
      let isOurs = false;
      for (const one of ids) {
        if (isOurs) break;
        id = one;
        isOurs = await takeEntry(prisma, id, entry);
      }
      if (!isOurs) {
        const before = await AuditLogEntry.first({ id });
        if (before?.result === "completed") return ALREADY_DONE;
        throw uncertainChange(serviceName);
      }
      try {
        const cleaned = stripNoise(await work());
        const made = targetIds.length > 0 ? null : targetIdOf(cleaned);
        await AuditLogEntry.where({ id })
          .updateAndCount({ result: "completed", ...(made && { targetIds: [made] }) })
          .catch(() => logger.warn(`${serviceName} ${action} succeeded, but the log could not be updated`));
        return typeof cleaned === "object" && cleaned !== null && !Array.isArray(cleaned)
          ? { status, ...cleaned }
          : { status, data: cleaned };
      } catch (error) {
        const isUncertain = !(error instanceof ConnectorError) || error.reason === "uncertain";
        await AuditLogEntry.where({ id })
          .updateAndCount({ result: isUncertain ? "uncertain" : "failed" })
          .catch(() => {});
        if (isUncertain) throw uncertainChange(serviceName, error);
        throw error;
      }
    });

  /**
   * Makes something new. It is the same as one that was made before when what `keys` name is the same, because a model words
   * the rest differently the next time. Two of one name in the same run are two, when there is something else in them.
   */
  const createOnce = (action: string, input: Record<string, unknown>, keys: string[], work: () => Promise<unknown>) => {
    const about = aboutKey(input, ...keys);
    const id = idOf(action, about, placeOf(`${action} ${about}`, JSON.stringify(input)));
    // The user has seen this very one and agreed to it, so it is not the one from before.
    return once(action, [id, ...(info.approval ? [idOfApproval(info.approval)] : [])], [], "created", work);
  };

  /** Adds something to what is there, such as a row, where asking for the same again in one run means one more. */
  const addOnce = (action: string, input: Record<string, unknown>, targetIds: string[], work: () => Promise<unknown>) => {
    const about = JSON.stringify(input);
    const id = info.approval ? idOfApproval(info.approval) : idOf(action, about, placeOf(`${action} ${about}`, null));
    return once(action, [id], targetIds, "done", work);
  };

  return { use, read, write, createOnce, addOnce };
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

function aboutKey(input: Record<string, unknown>, ...keys: string[]): string {
  return JSON.stringify(keys.map((key) => input[key] ?? ""));
}
