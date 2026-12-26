import { randomUUID } from "node:crypto";

import { Inject, Injectable, Logger } from "@nestjs/common";

import type { CalendarAccess } from "../../agent-core/tools/calendar-access.ts";
import { PrismaService } from "../../prisma.service.ts";
import { uuidOf } from "../../uuid-of.ts";
import { type ConnectionRow, ConnectionService } from "../connection.service.ts";
import { ConnectorError } from "../connector-error.ts";
import { type CalendarAccount, CalendarClient } from "./calendar-client.ts";

export interface CalendarReplyInfo {
  /** What the user asked for. Duplicate retries of the same create do not make a second event. */
  requestId: string;
  timeZone?: string;
  signal: AbortSignal;
  /** Called before the model reads or writes calendar data, so nothing from it goes into memory. */
  onUse: (connectionId: string) => Promise<void>;
}

const ALREADY_DONE = {
  status: "already_done",
  note: "This was already created for this message of the user, so nothing new was created.",
};

/** What Dolphin may do in the Google Calendar of a user. Executes directly when requested. */
@Injectable()
export class CalendarService {
  private readonly logger = new Logger(CalendarService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(CalendarClient) private readonly calendar: CalendarClient,
  ) {}

  /** Undefined when the user has not connected it, or has to connect it again. */
  async connectionOf(userId: string): Promise<ConnectionRow | undefined> {
    const row = await this.connections.find(userId, "google_calendar");
    return row?.status === "active" ? row : undefined;
  }

  open(row: ConnectionRow, info: CalendarReplyInfo): CalendarAccess {
    const account: CalendarAccount = { userId: row.userId, accountId: row.vendorConnectionId };
    let isMarked = false;

    const use = async <T>(work: () => Promise<T>): Promise<T> => {
      if (!isMarked) await info.onUse(row.id);
      isMarked = true;
      try {
        return await work();
      } catch (error) {
        if (error instanceof ConnectorError && error.reason === "reconnect") await this.connections.markEnded(row);
        throw error;
      }
    };

    const write = <T extends Record<string, unknown>>(
      action: string,
      targetIds: string[],
      work: () => Promise<T>,
    ) => use(() => this.runWrite(row, info, action, targetIds, work));

    const createOnce = <T extends Record<string, unknown>>(
      action: string,
      about: string,
      work: () => Promise<T>,
    ) => use(() => this.createOnce(row, info, action, about, work));

    return {
      account: row.externalAccount,
      listEvents: (input) =>
        use(async () =>
          stripNoise(await this.calendar.listEvents(account, { ...input, timeZone: input.timeZone ?? info.timeZone })),
        ),
      listAllCalendarEvents: (input) =>
        use(async () => stripNoise(await this.calendar.listAllCalendarEvents(account, input))),
      findEvents: (input) => use(async () => stripNoise(await this.calendar.findEvents(account, input))),
      getEvent: (input) =>
        use(async () =>
          stripNoise(await this.calendar.getEvent(account, { ...input, timeZone: input.timeZone ?? info.timeZone })),
        ),
      createEvent: (input) =>
        createOnce(
          "create_event",
          JSON.stringify([
            input.calendarId ?? "primary",
            input.summary ?? "",
            input.startDatetime ?? input.startDate ?? "",
          ]),
          async () => {
            const created = await this.calendar.createEvent(account, {
              ...input,
              timezone: input.timezone ?? info.timeZone,
            });
            return { status: "created", ...stripNoise(created) };
          },
        ),
      quickAddEvent: (input) =>
        createOnce(
          "quick_add_event",
          JSON.stringify([input.calendarId ?? "primary", input.text]),
          async () => {
            const created = await this.calendar.quickAddEvent(account, input);
            return { status: "created", ...stripNoise(created) };
          },
        ),
      updateEvent: (input) =>
        write("update_event", [input.eventId], async () => {
          const updated = await this.calendar.updateEvent(account, {
            ...input,
            timezone: input.timezone ?? info.timeZone,
          });
          return { status: "updated", ...stripNoise(updated) };
        }),
      patchEvent: (input) =>
        write("patch_event", [input.eventId], async () => {
          const needsTimeZone = input.startTime !== undefined || input.endTime !== undefined;
          const updated = await this.calendar.patchEvent(account, {
            ...input,
            timezone: input.timezone ?? (needsTimeZone ? info.timeZone : undefined),
          });
          return { status: "updated", ...stripNoise(updated) };
        }),
      deleteEvent: (input) =>
        write("delete_event", [input.eventId], async () => {
          const deleted = await this.calendar.deleteEvent(account, input);
          return { status: "deleted", ...stripNoise(deleted) };
        }),
      listEventInstances: (input) =>
        use(async () =>
          stripNoise(
            await this.calendar.listEventInstances(account, { ...input, timeZone: input.timeZone ?? info.timeZone }),
          ),
        ),
      moveEvent: (input) =>
        write("move_event", [input.eventId, input.destination], async () => {
          const moved = await this.calendar.moveEvent(account, input);
          return { status: "moved", ...stripNoise(moved) };
        }),
      removeAttendee: (input) =>
        write("remove_attendee", [input.eventId], async () => {
          const updated = await this.calendar.removeAttendee(account, input);
          return { status: "updated", ...stripNoise(updated) };
        }),
      freeBusyQuery: (input) =>
        use(async () =>
          stripNoise(
            await this.calendar.freeBusyQuery(account, { ...input, timeZone: input.timeZone ?? info.timeZone }),
          ),
        ),
      findFreeSlots: (input) =>
        use(async () =>
          stripNoise(
            await this.calendar.findFreeSlots(account, { ...input, timezone: input.timezone ?? info.timeZone }),
          ),
        ),
      listCalendars: (input) => use(async () => stripNoise(await this.calendar.listCalendars(account, input))),
      getCalendar: (input) => use(async () => stripNoise(await this.calendar.getCalendar(account, input))),
      createCalendar: (input) =>
        createOnce("create_calendar", JSON.stringify([input.summary]), async () => {
          const created = await this.calendar.createCalendar(account, {
            ...input,
            timezone: input.timezone ?? info.timeZone,
          });
          return { status: "created", ...stripNoise(created) };
        }),
      patchCalendar: (input) =>
        write("update_calendar", [input.calendarId], async () => {
          const updated = await this.calendar.patchCalendar(account, input);
          return { status: "updated", ...stripNoise(updated) };
        }),
      deleteCalendar: (input) =>
        write("delete_calendar", [input.calendarId], async () => {
          const deleted = await this.calendar.deleteCalendar(account, input);
          return { status: "deleted", ...stripNoise(deleted) };
        }),
    };
  }

  private async runWrite<T>(
    row: ConnectionRow,
    { signal }: CalendarReplyInfo,
    action: string,
    targetIds: string[],
    work: () => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted();
    try {
      const result = await work();
      await this.prisma.db.orm.public.AuditLogEntry.create({
        id: randomUUID(),
        userId: row.userId,
        connectionId: row.id,
        connectorId: "google_calendar",
        action,
        targetIds,
        result: "completed",
      }).catch(() => this.logger.warn(`Calendar ${action} succeeded, but audit log could not be written`));
      return result;
    } catch (error) {
      const isUncertain = !(error instanceof ConnectorError) || error.reason === "uncertain";
      await this.prisma.db.orm.public.AuditLogEntry.create({
        id: randomUUID(),
        userId: row.userId,
        connectionId: row.id,
        connectorId: "google_calendar",
        action,
        targetIds,
        result: isUncertain ? "uncertain" : "failed",
      }).catch(() => {});
      if (isUncertain) throw uncertain(error);
      throw error;
    }
  }

  /**
   * A reply that is written again, or taken over by another server, runs its last tools again.
   * Keying creates by requestId + action + summary/start keeps retries from duplicating the same event or calendar.
   */
  private async createOnce<T>(
    { id: connectionId, userId }: ConnectionRow,
    { requestId, signal }: CalendarReplyInfo,
    action: string,
    about: string,
    work: () => Promise<T>,
  ): Promise<T | typeof ALREADY_DONE> {
    signal.throwIfAborted();
    const { AuditLogEntry } = this.prisma.db.orm.public;
    const id = uuidOf(JSON.stringify(["google_calendar", requestId, action, about]));
    const isOurs = await this.take(id, {
      userId,
      connectionId,
      connectorId: "google_calendar",
      action,
      targetIds: [],
      result: "started",
    });
    if (!isOurs) {
      const before = await AuditLogEntry.first({ id });
      if (before?.result === "completed") return ALREADY_DONE;
      throw uncertain();
    }
    try {
      const result = await work();
      const targetId = targetIdOf(result);
      await AuditLogEntry.where({ id })
        .updateAndCount({ result: "completed", targetIds: targetId ? [targetId] : [] })
        .catch(() => this.logger.warn(`Calendar ${action} succeeded, but the log could not be updated`));
      return result;
    } catch (error) {
      const isUncertain = !(error instanceof ConnectorError) || error.reason === "uncertain";
      await AuditLogEntry.where({ id }).updateAndCount({ result: isUncertain ? "uncertain" : "failed" });
      if (isUncertain) throw uncertain(error);
      throw error;
    }
  }

  private async take(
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
    const { AuditLogEntry } = this.prisma.db.orm.public;
    try {
      await AuditLogEntry.create({ id, ...entry });
      return true;
    } catch (error) {
      if (!(await AuditLogEntry.first({ id }))) throw error;
      return (await AuditLogEntry.where({ id, result: "failed" }).updateAndCount({ result: "started" })) > 0;
    }
  }
}

const NOISE_KEYS = new Set(["etag", "kind", "display_url", "composio_execution_message"]);

/** Strips redundant Google/Composio metadata recursively so tool output stays compact for the model. */
function stripNoise<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripNoise) as T;
  if (typeof value !== "object" || value === null) return value;
  const cleaned: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (NOISE_KEYS.has(key) || entry === undefined || entry === null) continue;
    cleaned[key] = stripNoise(entry);
  }
  return cleaned as T;
}

function targetIdOf(result: unknown): string | null {
  if (typeof result !== "object" || result === null) return null;
  const record = result as Record<string, unknown>;
  if (typeof record.id === "string") return record.id;
  for (const key of ["response_data", "event"]) {
    const nested = record[key];
    if (typeof nested === "object" && nested !== null && typeof (nested as Record<string, unknown>).id === "string") {
      return (nested as Record<string, unknown>).id as string;
    }
  }
  return null;
}

function uncertain(cause?: unknown): ConnectorError {
  return new ConnectorError(
    "uncertain",
    "It is not known whether this calendar change went through. Do not repeat it automatically. Tell the user to check Google Calendar.",
    { cause },
  );
}
