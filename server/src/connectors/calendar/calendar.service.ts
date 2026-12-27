import { Inject, Injectable, Logger } from "@nestjs/common";

import type { CalendarAccess } from "../../agent-core/tools/calendar-access.ts";
import { PrismaService } from "../../prisma.service.ts";
import { type ConnectionRow, ConnectionService } from "../connection.service.ts";
import { accountOf, type ReplyInfo } from "../reply-info.ts";
import { createWorkspaceRunner } from "../workspace-runner.ts";
import { CalendarClient } from "./calendar-client.ts";

/** What Dolphin may do in the Google Calendar of a user. Whether the user has to agree first is decided before it gets here. */
@Injectable()
export class CalendarService {
  private readonly logger = new Logger(CalendarService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(CalendarClient) private readonly calendar: CalendarClient,
  ) {}

  open(row: ConnectionRow, info: ReplyInfo): CalendarAccess {
    const account = accountOf(row, info);
    const { read, write, createOnce } = createWorkspaceRunner({
      connectorId: "google_calendar",
      serviceName: "Google Calendar",
      prisma: this.prisma,
      connections: this.connections,
      logger: this.logger,
      row,
      info,
    });
    const timeZone = info.timeZone;

    return {
      account: row.externalAccount,
      listEvents: (input) => read(() => this.calendar.listEvents(account, eachTime({ timeZone, ...input }))),
      listAllCalendarEvents: (input) => read(() => this.calendar.listAllCalendarEvents(account, { singleEvents: true, ...input })),
      findEvents: (input) => read(() => this.calendar.findEvents(account, eachTime(input))),
      getEvent: (input) => read(() => this.calendar.getEvent(account, { timeZone, ...input })),
      createEvent: (input) =>
        createOnce("create_event", { calendarId: "primary", ...input }, ["calendarId", "summary", input.startDatetime ? "startDatetime" : "startDate"], () =>
          this.calendar.createEvent(account, { timezone: timeZone, ...input }),
        ),
      quickAddEvent: (input) =>
        createOnce("quick_add_event", { calendarId: "primary", ...input }, ["calendarId", "text"], () => this.calendar.quickAddEvent(account, input)),
      patchEvent: (input) =>
        write("patch_event", [input.eventId], () => {
          const isMoved = input.startTime !== undefined || input.endTime !== undefined;
          return this.calendar.patchEvent(account, { ...(isMoved && { timezone: timeZone }), ...input });
        }),
      deleteEvent: (input) => write("delete_event", [input.eventId], () => this.calendar.deleteEvent(account, input)),
      listEventInstances: (input) => read(() => this.calendar.listEventInstances(account, { timeZone, ...input })),
      moveEvent: (input) => write("move_event", [input.eventId, input.destination], () => this.calendar.moveEvent(account, input)),
      removeAttendee: (input) => write("remove_attendee", [input.eventId], () => this.calendar.removeAttendee(account, input)),
      freeBusyQuery: (input) => read(() => this.calendar.freeBusyQuery(account, { timeZone, ...input })),
      findFreeSlots: (input) => read(() => this.calendar.findFreeSlots(account, { timezone: timeZone, ...input })),
      listCalendars: (input) => read(() => this.calendar.listCalendars(account, input)),
      getCalendar: (input) => read(() => this.calendar.getCalendar(account, input)),
      createCalendar: (input) =>
        createOnce("create_calendar", { ...input }, ["summary"], () => this.calendar.createCalendar(account, { timezone: timeZone, ...input })),
      patchCalendar: (input) => write("update_calendar", [input.calendarId], () => this.calendar.patchCalendar(account, input)),
      deleteCalendar: (input) => write("delete_calendar", [input.calendarId], () => this.calendar.deleteCalendar(account, input)),
    };
  }
}

/**
 * Each time that something comes, as people mean it. Without this Google gives a whole series once, with the date of its
 * first time, and deleting that deletes all of it.
 */
function eachTime<T extends { timeMin?: string; singleEvents?: boolean; orderBy?: "startTime" | "updated" }>(input: T): T {
  if (input.timeMin === undefined) return input;
  const singleEvents = input.singleEvents ?? true;
  return { ...input, singleEvents, ...(singleEvents && !input.orderBy && { orderBy: "startTime" }) };
}
