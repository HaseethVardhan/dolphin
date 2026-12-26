import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";

import type {
  CreateCalendarInput,
  CreateEventInput,
  DeleteCalendarInput,
  DeleteEventInput,
  FindEventsInput,
  FindFreeSlotsInput,
  FreeBusyQueryInput,
  GetCalendarInput,
  GetEventInput,
  ListAllCalendarEventsInput,
  ListCalendarsInput,
  ListEventInstancesInput,
  ListEventsInput,
  MoveEventInput,
  PatchCalendarInput,
  PatchEventInput,
  QuickAddEventInput,
  RemoveAttendeeInput,
  UpdateEventInput,
} from "../../agent-core/tools/calendar-access.ts";
import { ComposioService } from "../composio.service.ts";
import { ConnectorError } from "../connector-error.ts";

/**
 * Composio changes what its tools take and give, so we name the version that this file was written for. Before
 * you raise it, run `npm run check:calendar`, which compares every call below with what Composio says of it.
 */
export const GOOGLE_CALENDAR_VERSION = "20261221_00";

/** All 19 Google Calendar operations offered to Dolphin. */
export const GOOGLE_CALENDAR_TOOLS = {
  GOOGLECALENDAR_EVENTS_LIST: [
    "calendarId",
    "timeMin",
    "timeMax",
    "timeZone",
    "query",
    "maxResults",
    "singleEvents",
    "orderBy",
    "showDeleted",
    "eventTypes",
    "pageToken",
    "maxAttendees",
    "updatedMin",
    "iCalUID",
    "showHiddenInvitations",
  ],
  GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS: [
    "time_min",
    "time_max",
    "q",
    "calendar_ids",
    "single_events",
    "show_deleted",
    "event_types",
    "response_detail",
    "max_results_per_calendar",
  ],
  GOOGLECALENDAR_FIND_EVENT: [
    "calendar_id",
    "query",
    "time_min",
    "time_max",
    "max_results",
    "single_events",
    "order_by",
    "show_deleted",
    "event_types",
    "page_token",
    "updated_min",
  ],
  GOOGLECALENDAR_EVENTS_GET: ["event_id", "calendar_id", "time_zone", "max_attendees"],
  GOOGLECALENDAR_CREATE_EVENT: [
    "calendar_id",
    "summary",
    "description",
    "location",
    "start_datetime",
    "end_datetime",
    "start_date",
    "end_date",
    "timezone",
    "event_duration_hour",
    "event_duration_minutes",
    "attendees",
    "recurrence",
    "reminders",
    "visibility",
    "transparency",
    "eventType",
    "send_updates",
    "create_meeting_room",
    "exclude_organizer",
    "guestsCanModify",
    "guestsCanInviteOthers",
    "guestsCanSeeOtherGuests",
  ],
  GOOGLECALENDAR_QUICK_ADD: ["text", "calendar_id", "send_updates"],
  GOOGLECALENDAR_UPDATE_EVENT: [
    "event_id",
    "calendar_id",
    "start_datetime",
    "end_datetime",
    "summary",
    "description",
    "location",
    "timezone",
    "event_duration_hour",
    "event_duration_minutes",
    "attendees",
    "recurrence",
    "visibility",
    "transparency",
    "eventType",
    "send_updates",
    "create_meeting_room",
    "guestsCanModify",
    "guestsCanInviteOthers",
    "guestsCanSeeOtherGuests",
  ],
  GOOGLECALENDAR_PATCH_EVENT: [
    "calendar_id",
    "event_id",
    "summary",
    "description",
    "location",
    "start_time",
    "end_time",
    "timezone",
    "attendees",
    "recurrence",
    "reminders",
    "visibility",
    "transparency",
    "status",
    "color_id",
    "rsvp_response",
    "send_updates",
    "guests_can_modify",
    "guests_can_invite_others",
    "guests_can_see_other_guests",
  ],
  GOOGLECALENDAR_DELETE_EVENT: ["event_id", "calendar_id", "send_updates"],
  GOOGLECALENDAR_EVENTS_INSTANCES: [
    "calendarId",
    "eventId",
    "timeMin",
    "timeMax",
    "timeZone",
    "maxResults",
    "pageToken",
    "showDeleted",
    "maxAttendees",
    "originalStart",
  ],
  GOOGLECALENDAR_EVENTS_MOVE: ["calendar_id", "event_id", "destination", "send_updates"],
  GOOGLECALENDAR_REMOVE_ATTENDEE: ["event_id", "calendar_id", "attendee_email"],
  GOOGLECALENDAR_FREE_BUSY_QUERY: ["items", "timeMin", "timeMax", "timeZone", "groupExpansionMax", "calendarExpansionMax"],
  GOOGLECALENDAR_FIND_FREE_SLOTS: ["items", "time_min", "time_max", "timezone", "group_expansion_max", "calendar_expansion_max"],
  GOOGLECALENDAR_LIST_CALENDARS: ["page_token", "sync_token", "max_results", "show_hidden", "show_deleted", "min_access_role"],
  GOOGLECALENDAR_GET_CALENDAR: ["calendar_id"],
  GOOGLECALENDAR_CREATE_CALENDAR: ["summary", "description", "location", "timezone"],
  GOOGLECALENDAR_PATCH_CALENDAR: ["calendar_id", "summary", "description", "location", "timezone"],
  GOOGLECALENDAR_CALENDARS_DELETE: ["calendar_id"],
} as const satisfies Record<string, readonly string[]>;

type GoogleCalendarTool = keyof typeof GOOGLE_CALENDAR_TOOLS;
type Input<T extends GoogleCalendarTool> = Partial<Record<(typeof GOOGLE_CALENDAR_TOOLS)[T][number], unknown>>;

/** Whose calendar it is, with the id that Composio gave the account. */
export interface CalendarAccount {
  userId: string;
  accountId: string;
}

const getCalendarSchema = z.object({ calendar_data: z.object({ id: z.email() }).loose() }).loose();
const listCalendarsSchema = z.object({ calendars: z.array(z.record(z.string(), z.unknown())) }).loose();
const recordSchema = z.record(z.string(), z.unknown());

/** Google Calendar as Composio offers it. Access tracking and audit logging live in `CalendarService`. */
@Injectable()
export class CalendarClient {
  constructor(@Inject(ComposioService) private readonly composio: ComposioService) {}

  async accountOf(account: CalendarAccount): Promise<string> {
    const data = await this.run(account, "GOOGLECALENDAR_GET_CALENDAR", { calendar_id: "primary" });
    return parse(getCalendarSchema, data).calendar_data.id.toLowerCase();
  }

  async listEvents(account: CalendarAccount, input: ListEventsInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_EVENTS_LIST",
      defined({
        calendarId: input.calendarId ?? "primary",
        timeMin: input.timeMin,
        timeMax: input.timeMax,
        timeZone: input.timeZone,
        query: input.query,
        maxResults: input.maxResults,
        singleEvents: input.singleEvents,
        orderBy: input.orderBy,
        showDeleted: input.showDeleted,
        eventTypes: input.eventTypes,
        pageToken: input.pageToken,
        maxAttendees: input.maxAttendees,
        updatedMin: input.updatedMin,
        iCalUID: input.iCalUID,
        showHiddenInvitations: input.showHiddenInvitations,
      }),
    );
    return parse(recordSchema, data);
  }

  async listAllCalendarEvents(account: CalendarAccount, input: ListAllCalendarEventsInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS",
      defined({
        time_min: input.timeMin,
        time_max: input.timeMax,
        q: input.query,
        calendar_ids: input.calendarIds,
        single_events: input.singleEvents,
        show_deleted: input.showDeleted,
        event_types: input.eventTypes,
        response_detail: input.responseDetail,
        max_results_per_calendar: input.maxResultsPerCalendar,
      }),
    );
    return parse(recordSchema, data);
  }

  async findEvents(account: CalendarAccount, input: FindEventsInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_FIND_EVENT",
      defined({
        calendar_id: input.calendarId ?? "primary",
        query: input.query,
        time_min: input.timeMin,
        time_max: input.timeMax,
        max_results: input.maxResults,
        single_events: input.singleEvents,
        order_by: input.orderBy,
        show_deleted: input.showDeleted,
        event_types: input.eventTypes,
        page_token: input.pageToken,
        updated_min: input.updatedMin,
      }),
    );
    return parse(recordSchema, data);
  }

  async getEvent(account: CalendarAccount, input: GetEventInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_EVENTS_GET",
      defined({
        event_id: input.eventId,
        calendar_id: input.calendarId ?? "primary",
        time_zone: input.timeZone,
        max_attendees: input.maxAttendees,
      }),
    );
    return parse(recordSchema, data);
  }

  async createEvent(account: CalendarAccount, input: CreateEventInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_CREATE_EVENT",
      defined({
        calendar_id: input.calendarId ?? "primary",
        summary: input.summary,
        description: input.description,
        location: input.location,
        start_datetime: input.startDatetime,
        end_datetime: input.endDatetime,
        start_date: input.startDate,
        end_date: input.endDate,
        timezone: input.timezone,
        event_duration_hour: input.eventDurationHour,
        event_duration_minutes: input.eventDurationMinutes,
        attendees: input.attendees,
        recurrence: input.recurrence,
        reminders: input.reminders,
        visibility: input.visibility,
        transparency: input.transparency,
        eventType: input.eventType,
        send_updates: input.sendUpdates,
        create_meeting_room: input.createMeetingRoom ?? false,
        exclude_organizer: input.excludeOrganizer,
        guestsCanModify: input.guestsCanModify,
        guestsCanInviteOthers: input.guestsCanInviteOthers,
        guestsCanSeeOtherGuests: input.guestsCanSeeOtherGuests,
      }),
      true,
    );
    return parse(recordSchema, data);
  }

  async quickAddEvent(account: CalendarAccount, input: QuickAddEventInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_QUICK_ADD",
      defined({
        text: input.text,
        calendar_id: input.calendarId ?? "primary",
        send_updates: input.sendUpdates,
      }),
      true,
    );
    return parse(recordSchema, data);
  }

  async updateEvent(account: CalendarAccount, input: UpdateEventInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_UPDATE_EVENT",
      defined({
        event_id: input.eventId,
        calendar_id: input.calendarId ?? "primary",
        start_datetime: input.startDatetime,
        end_datetime: input.endDatetime,
        summary: input.summary,
        description: input.description,
        location: input.location,
        timezone: input.timezone,
        event_duration_hour: input.eventDurationHour,
        event_duration_minutes: input.eventDurationMinutes,
        attendees: input.attendees,
        recurrence: input.recurrence,
        visibility: input.visibility,
        transparency: input.transparency,
        eventType: input.eventType,
        send_updates: input.sendUpdates,
        create_meeting_room: input.createMeetingRoom ?? false,
        guestsCanModify: input.guestsCanModify,
        guestsCanInviteOthers: input.guestsCanInviteOthers,
        guestsCanSeeOtherGuests: input.guestsCanSeeOtherGuests,
      }),
      true,
    );
    return parse(recordSchema, data);
  }

  async patchEvent(account: CalendarAccount, input: PatchEventInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_PATCH_EVENT",
      defined({
        calendar_id: input.calendarId ?? "primary",
        event_id: input.eventId,
        summary: input.summary,
        description: input.description,
        location: input.location,
        start_time: input.startTime,
        end_time: input.endTime,
        timezone: input.timezone,
        attendees: input.attendees,
        recurrence: input.recurrence,
        reminders: input.reminders,
        visibility: input.visibility,
        transparency: input.transparency,
        status: input.status,
        color_id: input.colorId,
        rsvp_response: input.rsvpResponse,
        send_updates: input.sendUpdates,
        guests_can_modify: input.guestsCanModify,
        guests_can_invite_others: input.guestsCanInviteOthers,
        guests_can_see_other_guests: input.guestsCanSeeOtherGuests,
      }),
      true,
    );
    return parse(recordSchema, data);
  }

  async deleteEvent(account: CalendarAccount, input: DeleteEventInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_DELETE_EVENT",
      defined({
        event_id: input.eventId,
        calendar_id: input.calendarId ?? "primary",
        send_updates: input.sendUpdates,
      }),
      true,
    );
    return parse(recordSchema, data);
  }

  async listEventInstances(account: CalendarAccount, input: ListEventInstancesInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_EVENTS_INSTANCES",
      defined({
        calendarId: input.calendarId ?? "primary",
        eventId: input.eventId,
        timeMin: input.timeMin,
        timeMax: input.timeMax,
        timeZone: input.timeZone,
        maxResults: input.maxResults,
        pageToken: input.pageToken,
        showDeleted: input.showDeleted,
        maxAttendees: input.maxAttendees,
        originalStart: input.originalStart,
      }),
    );
    return parse(recordSchema, data);
  }

  async moveEvent(account: CalendarAccount, input: MoveEventInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_EVENTS_MOVE",
      defined({
        calendar_id: input.calendarId ?? "primary",
        event_id: input.eventId,
        destination: input.destination,
        send_updates: input.sendUpdates,
      }),
      true,
    );
    return parse(recordSchema, data);
  }

  async removeAttendee(account: CalendarAccount, input: RemoveAttendeeInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_REMOVE_ATTENDEE",
      defined({
        event_id: input.eventId,
        calendar_id: input.calendarId ?? "primary",
        attendee_email: input.attendeeEmail,
      }),
      true,
    );
    return parse(recordSchema, data);
  }

  async freeBusyQuery(account: CalendarAccount, input: FreeBusyQueryInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_FREE_BUSY_QUERY",
      defined({
        items: input.items.map((id) => ({ id })),
        timeMin: input.timeMin,
        timeMax: input.timeMax,
        timeZone: input.timeZone,
        groupExpansionMax: input.groupExpansionMax,
        calendarExpansionMax: input.calendarExpansionMax,
      }),
    );
    return parse(recordSchema, data);
  }

  async findFreeSlots(account: CalendarAccount, input: FindFreeSlotsInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_FIND_FREE_SLOTS",
      defined({
        items: input.items ?? ["primary"],
        time_min: input.timeMin,
        time_max: input.timeMax,
        timezone: input.timezone,
        group_expansion_max: input.groupExpansionMax,
        calendar_expansion_max: input.calendarExpansionMax,
      }),
    );
    return parse(recordSchema, data);
  }

  async listCalendars(account: CalendarAccount, input: ListCalendarsInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_LIST_CALENDARS",
      defined({
        page_token: input.pageToken,
        sync_token: input.syncToken,
        max_results: input.maxResults,
        show_hidden: input.showHidden,
        show_deleted: input.showDeleted,
        min_access_role: input.minAccessRole,
      }),
    );
    return parse(listCalendarsSchema, data);
  }

  async getCalendar(account: CalendarAccount, input: GetCalendarInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_GET_CALENDAR",
      defined({ calendar_id: input.calendarId ?? "primary" }),
    );
    return parse(recordSchema, data);
  }

  async createCalendar(account: CalendarAccount, input: CreateCalendarInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_CREATE_CALENDAR",
      defined({
        summary: input.summary,
        description: input.description,
        location: input.location,
        timezone: input.timezone,
      }),
      true,
    );
    return parse(recordSchema, data);
  }

  async patchCalendar(account: CalendarAccount, input: PatchCalendarInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_PATCH_CALENDAR",
      defined({
        calendar_id: input.calendarId,
        summary: input.summary,
        description: input.description,
        location: input.location,
        timezone: input.timezone,
      }),
      true,
    );
    return parse(recordSchema, data);
  }

  async deleteCalendar(account: CalendarAccount, input: DeleteCalendarInput): Promise<Record<string, unknown>> {
    const data = await this.run(
      account,
      "GOOGLECALENDAR_CALENDARS_DELETE",
      defined({ calendar_id: input.calendarId }),
      true,
    );
    return parse(recordSchema, data);
  }

  private run<T extends GoogleCalendarTool>(
    account: CalendarAccount,
    tool: T,
    input: Input<T>,
    isWrite = false,
  ): Promise<unknown> {
    return this.composio.run({ ...account, tool, version: GOOGLE_CALENDAR_VERSION, input: { ...input }, isWrite });
  }
}

function defined<T extends Record<string, unknown>>(values: T): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Partial<T>;
}

/** What comes back is not ours. An answer that we do not know must not pass for an empty calendar. */
function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  const where = parsed.error.issues.map(({ path }) => path.join(".")).join(", ");
  throw new ConnectorError("unavailable", `Google Calendar gave an answer that Dolphin does not understand (${where}).`);
}
