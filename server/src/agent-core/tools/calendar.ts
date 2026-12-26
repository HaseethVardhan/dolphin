import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { calendarAccessSchema } from "./calendar-access.ts";

const LONGEST_SUBJECT = 60;

const calendarId = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .describe("Calendar ID, such as `primary` for the user's main calendar, or an ID from `list_calendars`.");
const eventId = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .describe("Event ID from `list_events`, `list_all_calendar_events`, `find_events`, or `get_event`.");
const eventType = z.enum(["birthday", "default", "focusTime", "outOfOffice", "workingLocation"]);
const filterEventType = z.enum([
  "birthday",
  "default",
  "focusTime",
  "fromGmail",
  "outOfOffice",
  "workingLocation",
]);
const visibility = z.enum(["default", "public", "private", "confidential"]);
const transparency = z.enum(["opaque", "transparent"]);
const sendUpdates = z
  .enum(["all", "externalOnly", "none"])
  .describe("Whether to email notifications to attendees (`all`, `externalOnly`, or `none`).");
const attendee = z.union([
  z.email(),
  z.object({
    email: z.email(),
    optional: z.boolean().optional(),
    displayName: z.string().trim().max(200).optional(),
    comment: z.string().trim().max(1_000).optional(),
    additionalGuests: z.number().int().min(0).max(100).optional(),
    resource: z.boolean().optional(),
  }),
]);
const reminders = z.object({
  useDefault: z.boolean(),
  overrides: z
    .array(
      z.object({
        method: z.enum(["email", "popup"]),
        minutes: z.number().int().min(0).max(40_320),
      }),
    )
    .max(5)
    .optional(),
});
const recurrence = z
  .array(z.string().trim().min(1).max(300))
  .max(20)
  .describe("RFC 5545 recurrence lines, e.g. `[\"RRULE:FREQ=WEEKLY;BYDAY=MO,WE\"]`.");

export function calendarTitleOf({ summary, text }: { summary?: unknown; text?: unknown }): string | null {
  const value = typeof summary === "string" ? summary : typeof text === "string" ? text : "";
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
}

export function calendarQueryOf({ query }: { query?: unknown }): string | null {
  if (typeof query !== "string") return null;
  const trimmed = query.trim().replace(/\s+/g, " ");
  return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
}

const listEvents = tool({
  description:
    "List events from one Google Calendar within a date range. Defaults to the primary calendar. Use `singleEvents: true` to expand recurring events into individual occurrences.",
  inputSchema: z.object({
    calendarId: calendarId.optional(),
    timeMin: z.string().trim().optional().describe("RFC3339 lower bound (exclusive) for event end time."),
    timeMax: z.string().trim().optional().describe("RFC3339 upper bound (exclusive) for event start time."),
    timeZone: z.string().trim().optional().describe("IANA time zone identifier, e.g. `Asia/Kolkata`."),
    query: z.string().trim().max(300).optional().describe("Free-text search terms."),
    maxResults: z.number().int().min(1).max(250).optional(),
    singleEvents: z.boolean().optional().describe("Expand recurring events into individual instances."),
    orderBy: z.enum(["startTime", "updated"]).optional().describe("`startTime` requires `singleEvents: true`."),
    showDeleted: z.boolean().optional(),
    eventTypes: z.array(filterEventType).optional(),
    pageToken: z.string().trim().optional(),
    maxAttendees: z.number().int().min(1).max(100).optional(),
    updatedMin: z.string().trim().optional(),
    iCalUID: z.string().trim().optional(),
    showHiddenInvitations: z.boolean().optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.listEvents(input),
});

const listAllCalendarEvents = tool({
  description:
    "List and deduplicate events across all accessible Google Calendars (or selected `calendarIds`) within a date range (max 400 days).",
  inputSchema: z.object({
    timeMin: z.string().trim().describe("RFC3339 lower bound with timezone offset (e.g. `2026-12-26T00:00:00+05:30`)."),
    timeMax: z.string().trim().describe("RFC3339 upper bound with timezone offset (e.g. `2026-12-27T00:00:00+05:30`)."),
    query: z.string().trim().max(300).optional().describe("Free-text search terms."),
    calendarIds: z.array(calendarId).max(50).optional().describe("Specific calendar IDs; omit to query all calendars."),
    singleEvents: z.boolean().optional(),
    showDeleted: z.boolean().optional(),
    eventTypes: z.array(filterEventType).optional(),
    responseDetail: z.enum(["minimal", "full"]).optional().describe("Use `minimal` for summaries or `full` for complete event objects."),
    maxResultsPerCalendar: z.number().int().min(1).max(2500).optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.listAllCalendarEvents(input),
});

const findEvents = tool({
  description: "Search for events in a Google Calendar using free text, time range, or event type.",
  inputSchema: z.object({
    calendarId: calendarId.optional(),
    query: z.string().trim().max(300).optional().describe("Search query matching summary, description, location, or attendees."),
    timeMin: z.string().trim().optional().describe("Lower bound for event end time (RFC3339)."),
    timeMax: z.string().trim().optional().describe("Upper bound for event start time (RFC3339)."),
    maxResults: z.number().int().min(1).max(250).optional(),
    singleEvents: z.boolean().optional(),
    orderBy: z.enum(["startTime", "updated"]).optional(),
    showDeleted: z.boolean().optional(),
    eventTypes: z.array(eventType).optional(),
    pageToken: z.string().trim().optional(),
    updatedMin: z.string().trim().optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.findEvents(input),
});

const getEvent = tool({
  description: "Get complete details of one Google Calendar event by its `eventId`.",
  inputSchema: z.object({
    eventId,
    calendarId: calendarId.optional(),
    timeZone: z.string().trim().optional(),
    maxAttendees: z.number().int().min(1).max(100).optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.getEvent(input),
});

const createEvent = tool({
  description:
    "Create a Google Calendar event (timed, all-day, or recurring). For timed events provide `startDatetime` (`YYYY-MM-DDTHH:MM:SS`) and either `endDatetime` or duration (`eventDurationHour` + `eventDurationMinutes`). For all-day events provide `startDate` and exclusive `endDate` (`YYYY-MM-DD`). Only set `createMeetingRoom: true` if the user wants a Google Meet link.",
  inputSchema: z.object({
    calendarId: calendarId.optional(),
    summary: z.string().trim().min(1).max(500).optional().describe("Event title."),
    description: z.string().trim().max(8_000).optional(),
    location: z.string().trim().max(1_000).optional(),
    startDatetime: z.string().trim().optional().describe("Timed start (`YYYY-MM-DDTHH:MM:SS`). Omit for all-day events."),
    endDatetime: z.string().trim().optional().describe("Timed end (`YYYY-MM-DDTHH:MM:SS`). Takes precedence over duration."),
    startDate: z.string().trim().optional().describe("Inclusive all-day start date (`YYYY-MM-DD`)."),
    endDate: z.string().trim().optional().describe("Exclusive all-day end date (`YYYY-MM-DD`)."),
    timezone: z.string().trim().optional().describe("IANA time zone name, e.g. `Asia/Kolkata`."),
    eventDurationHour: z.number().int().min(0).max(168).optional(),
    eventDurationMinutes: z.number().int().min(0).max(59).optional().describe("Minutes 0-59 only; use `eventDurationHour` for hours."),
    attendees: z.array(attendee).max(100).optional(),
    recurrence: recurrence.optional(),
    reminders: reminders.optional(),
    visibility: visibility.optional(),
    transparency: transparency.optional(),
    eventType: eventType.optional(),
    sendUpdates: sendUpdates.optional(),
    createMeetingRoom: z.boolean().optional().describe("Set true only when the user wants a Google Meet link."),
    excludeOrganizer: z.boolean().optional(),
    guestsCanModify: z.boolean().optional(),
    guestsCanInviteOthers: z.boolean().optional(),
    guestsCanSeeOtherGuests: z.boolean().optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.createEvent(input),
});

const quickAddEvent = tool({
  description:
    "Quickly create a simple Google Calendar event from natural-language text (e.g. `Dentist tomorrow at 3pm`). Does not support attendees or recurrence.",
  inputSchema: z.object({
    text: z.string().trim().min(1).max(500).describe("Natural-language description of the event."),
    calendarId: calendarId.optional(),
    sendUpdates: sendUpdates.optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.quickAddEvent(input),
});

const updateEvent = tool({
  description:
    "Replace an existing Google Calendar event using its `eventId` and required `startDatetime`. Omitted fields can be cleared; prefer `patch_event` when modifying only specific fields.",
  inputSchema: z.object({
    eventId,
    calendarId: calendarId.optional(),
    startDatetime: z.string().trim().min(1).describe("Required start time (`YYYY-MM-DDTHH:MM:SS`)."),
    endDatetime: z.string().trim().optional(),
    summary: z.string().trim().max(500).optional(),
    description: z.string().trim().max(8_000).optional(),
    location: z.string().trim().max(1_000).optional(),
    timezone: z.string().trim().optional(),
    eventDurationHour: z.number().int().min(0).max(168).optional(),
    eventDurationMinutes: z.number().int().min(0).max(59).optional(),
    attendees: z.array(attendee).max(100).optional(),
    recurrence: recurrence.optional(),
    visibility: visibility.optional(),
    transparency: transparency.optional(),
    eventType: eventType.optional(),
    sendUpdates: sendUpdates.optional(),
    createMeetingRoom: z.boolean().optional(),
    guestsCanModify: z.boolean().optional(),
    guestsCanInviteOthers: z.boolean().optional(),
    guestsCanSeeOtherGuests: z.boolean().optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.updateEvent(input),
});

const patchEvent = tool({
  description:
    "Partially update specific fields of an existing Google Calendar event (title, time, description, location, attendees, recurrence, reminders, visibility, status, or RSVP response). Note: passing `attendees` replaces the entire attendee list.",
  inputSchema: z.object({
    eventId,
    calendarId: calendarId.optional(),
    summary: z.string().trim().max(500).optional(),
    description: z.string().trim().max(8_000).optional(),
    location: z.string().trim().max(1_000).optional(),
    startTime: z.string().trim().optional().describe("RFC3339 timestamp or `YYYY-MM-DD` for all-day events."),
    endTime: z.string().trim().optional().describe("RFC3339 timestamp or exclusive `YYYY-MM-DD` for all-day events."),
    timezone: z.string().trim().optional(),
    attendees: z.array(z.email()).max(100).optional().describe("Replaces all existing attendees."),
    recurrence: recurrence.optional(),
    reminders: reminders.optional(),
    visibility: visibility.optional(),
    transparency: transparency.optional(),
    status: z.enum(["confirmed", "tentative", "cancelled"]).optional(),
    colorId: z.string().trim().max(20).optional(),
    rsvpResponse: z.enum(["needsAction", "declined", "tentative", "accepted"]).optional(),
    sendUpdates: sendUpdates.optional(),
    guestsCanModify: z.boolean().optional(),
    guestsCanInviteOthers: z.boolean().optional(),
    guestsCanSeeOtherGuests: z.boolean().optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.patchEvent(input),
});

const deleteEvent = tool({
  description: "Delete or cancel an event from Google Calendar by its `eventId`.",
  inputSchema: z.object({
    eventId,
    calendarId: calendarId.optional(),
    sendUpdates: sendUpdates.optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.deleteEvent(input),
});

const listEventInstances = tool({
  description: "Retrieve individual occurrences (instances) of a recurring Google Calendar event.",
  inputSchema: z.object({
    eventId: eventId.describe("The recurring master event ID."),
    calendarId: calendarId.optional(),
    timeMin: z.string().trim().optional().describe("RFC3339 lower bound (inclusive) for instance end time."),
    timeMax: z.string().trim().optional().describe("RFC3339 upper bound (exclusive) for instance start time."),
    timeZone: z.string().trim().optional(),
    maxResults: z.number().int().min(1).max(250).optional(),
    pageToken: z.string().trim().optional(),
    showDeleted: z.boolean().optional(),
    maxAttendees: z.number().int().min(1).max(100).optional(),
    originalStart: z.string().trim().optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.listEventInstances(input),
});

const moveEvent = tool({
  description: "Move a default Google Calendar event from one calendar to another.",
  inputSchema: z.object({
    eventId,
    calendarId: calendarId.optional().describe("Source calendar ID (defaults to `primary`)."),
    destination: calendarId.describe("Destination calendar ID."),
    sendUpdates: sendUpdates.optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.moveEvent(input),
});

const removeEventAttendee = tool({
  description: "Remove a single attendee by email address from a Google Calendar event.",
  inputSchema: z.object({
    eventId,
    calendarId: calendarId.optional(),
    attendeeEmail: z.email().describe("Email address of the attendee to remove."),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.removeAttendee(input),
});

const checkAvailability = tool({
  description: "Query raw busy intervals across one or more Google Calendars within a time range.",
  inputSchema: z.object({
    timeMin: z.string().trim().describe("RFC3339 start of the interval."),
    timeMax: z.string().trim().describe("RFC3339 end of the interval (must be after `timeMin`)."),
    items: z.array(calendarId).min(1).max(50).describe("Calendar IDs or email addresses to check, e.g. `[\"primary\"]`."),
    timeZone: z.string().trim().optional(),
    groupExpansionMax: z.number().int().min(1).max(100).optional(),
    calendarExpansionMax: z.number().int().min(1).max(50).optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.freeBusyQuery(input),
});

const findFreeSlots = tool({
  description: "Find available free time gaps across one or more Google Calendars within a time range (max 89 days).",
  inputSchema: z.object({
    items: z.array(calendarId).min(1).max(50).optional().describe("Calendar IDs to check (defaults to `[\"primary\"]`)."),
    timeMin: z.string().trim().optional().describe("Start datetime (ISO/RFC3339)."),
    timeMax: z.string().trim().optional().describe("End datetime (ISO/RFC3339)."),
    timezone: z.string().trim().optional(),
    groupExpansionMax: z.number().int().min(1).max(100).optional(),
    calendarExpansionMax: z.number().int().min(1).max(50).optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.findFreeSlots(input),
});

const listCalendars = tool({
  description: "List all Google Calendars accessible to the user, including their IDs, titles, and access roles.",
  inputSchema: z.object({
    pageToken: z.string().trim().optional(),
    syncToken: z.string().trim().optional(),
    maxResults: z.number().int().min(1).max(250).optional(),
    showHidden: z.boolean().optional(),
    showDeleted: z.boolean().optional(),
    minAccessRole: z.enum(["freeBusyReader", "reader", "writerWithoutPrivateAccess", "writer", "owner"]).optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.listCalendars(input),
});

const getCalendar = tool({
  description: "Retrieve metadata details (title, description, location, timezone) for a Google Calendar.",
  inputSchema: z.object({
    calendarId: calendarId.optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.getCalendar(input),
});

const createCalendar = tool({
  description: "Create a new secondary Google Calendar.",
  inputSchema: z.object({
    summary: z.string().trim().min(1).max(300).describe("Title of the new calendar."),
    description: z.string().trim().max(4_000).optional(),
    location: z.string().trim().max(500).optional(),
    timezone: z.string().trim().optional().describe("IANA time zone name, e.g. `Asia/Kolkata`."),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.createCalendar(input),
});

const updateCalendar = tool({
  description: "Partially update a Google Calendar's title, description, location, or time zone.",
  inputSchema: z.object({
    calendarId: calendarId.describe("ID of the calendar to update."),
    summary: z.string().trim().min(1).max(300).optional(),
    description: z.string().trim().max(4_000).optional(),
    location: z.string().trim().max(500).optional(),
    timezone: z.string().trim().optional(),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.patchCalendar(input),
});

const deleteCalendar = tool({
  description: "Permanently delete a secondary Google Calendar (primary calendars cannot be deleted).",
  inputSchema: z.object({
    calendarId: calendarId.describe("ID of the secondary calendar to delete."),
  }),
  contextSchema: calendarAccessSchema,
  execute: (input, { context }) => context.deleteCalendar(input),
});

/** Only offered while the user has their Google Calendar connected. */
export const calendarTools = {
  list_events: listEvents,
  list_all_calendar_events: listAllCalendarEvents,
  find_events: findEvents,
  get_event: getEvent,
  create_event: createEvent,
  quick_add_event: quickAddEvent,
  update_event: updateEvent,
  patch_event: patchEvent,
  delete_event: deleteEvent,
  list_event_instances: listEventInstances,
  move_event: moveEvent,
  remove_event_attendee: removeEventAttendee,
  check_availability: checkAvailability,
  find_free_slots: findFreeSlots,
  list_calendars: listCalendars,
  get_calendar: getCalendar,
  create_calendar: createCalendar,
  update_calendar: updateCalendar,
  delete_calendar: deleteCalendar,
};
