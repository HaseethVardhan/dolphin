import { z } from "zod";

export type CalendarEventType = "birthday" | "default" | "focusTime" | "outOfOffice" | "workingLocation";
export type CalendarFilterEventType = CalendarEventType | "fromGmail";
export type CalendarVisibility = "default" | "public" | "private" | "confidential";
export type CalendarTransparency = "opaque" | "transparent";
export type CalendarSendUpdates = "all" | "externalOnly" | "none";
export type CalendarEventStatus = "confirmed" | "tentative" | "cancelled";
export type CalendarRsvpResponse = "needsAction" | "declined" | "tentative" | "accepted";
export type CalendarMinAccessRole = "freeBusyReader" | "reader" | "writerWithoutPrivateAccess" | "writer" | "owner";

export interface CalendarAttendeeInput {
  email: string;
  optional?: boolean;
  displayName?: string;
  comment?: string;
  additionalGuests?: number;
  resource?: boolean;
}

export interface CalendarReminderOverride {
  method: "email" | "popup";
  minutes: number;
}

export interface CalendarRemindersInput {
  useDefault: boolean;
  overrides?: CalendarReminderOverride[];
}

export interface ListEventsInput {
  calendarId?: string;
  timeMin?: string;
  timeMax?: string;
  timeZone?: string;
  query?: string;
  maxResults?: number;
  singleEvents?: boolean;
  orderBy?: "startTime" | "updated";
  showDeleted?: boolean;
  eventTypes?: CalendarFilterEventType[];
  pageToken?: string;
  maxAttendees?: number;
  updatedMin?: string;
  iCalUID?: string;
  showHiddenInvitations?: boolean;
}

export interface ListAllCalendarEventsInput {
  timeMin: string;
  timeMax: string;
  query?: string;
  calendarIds?: string[];
  singleEvents?: boolean;
  showDeleted?: boolean;
  eventTypes?: CalendarFilterEventType[];
  responseDetail?: "minimal" | "full";
  maxResultsPerCalendar?: number;
}

export interface FindEventsInput {
  calendarId?: string;
  query?: string;
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
  singleEvents?: boolean;
  orderBy?: "startTime" | "updated";
  showDeleted?: boolean;
  eventTypes?: CalendarEventType[];
  pageToken?: string;
  updatedMin?: string;
}

export interface GetEventInput {
  eventId: string;
  calendarId?: string;
  timeZone?: string;
  maxAttendees?: number;
}

export interface CreateEventInput {
  calendarId?: string;
  summary?: string;
  description?: string;
  location?: string;
  startDatetime?: string;
  endDatetime?: string;
  startDate?: string;
  endDate?: string;
  timezone?: string;
  eventDurationHour?: number;
  eventDurationMinutes?: number;
  attendees?: (string | CalendarAttendeeInput)[];
  recurrence?: string[];
  reminders?: CalendarRemindersInput;
  visibility?: CalendarVisibility;
  transparency?: CalendarTransparency;
  eventType?: CalendarEventType;
  sendUpdates?: CalendarSendUpdates;
  createMeetingRoom?: boolean;
  excludeOrganizer?: boolean;
  guestsCanModify?: boolean;
  guestsCanInviteOthers?: boolean;
  guestsCanSeeOtherGuests?: boolean;
}

export interface QuickAddEventInput {
  text: string;
  calendarId?: string;
  sendUpdates?: CalendarSendUpdates;
}

export interface UpdateEventInput {
  eventId: string;
  calendarId?: string;
  startDatetime: string;
  endDatetime?: string;
  summary?: string;
  description?: string;
  location?: string;
  timezone?: string;
  eventDurationHour?: number;
  eventDurationMinutes?: number;
  attendees?: (string | CalendarAttendeeInput)[];
  recurrence?: string[];
  visibility?: CalendarVisibility;
  transparency?: CalendarTransparency;
  eventType?: CalendarEventType;
  sendUpdates?: CalendarSendUpdates;
  createMeetingRoom?: boolean;
  guestsCanModify?: boolean;
  guestsCanInviteOthers?: boolean;
  guestsCanSeeOtherGuests?: boolean;
}

export interface PatchEventInput {
  calendarId?: string;
  eventId: string;
  summary?: string;
  description?: string;
  location?: string;
  startTime?: string;
  endTime?: string;
  timezone?: string;
  attendees?: string[];
  recurrence?: string[];
  reminders?: CalendarRemindersInput;
  visibility?: CalendarVisibility;
  transparency?: CalendarTransparency;
  status?: CalendarEventStatus;
  colorId?: string;
  rsvpResponse?: CalendarRsvpResponse;
  sendUpdates?: CalendarSendUpdates;
  guestsCanModify?: boolean;
  guestsCanInviteOthers?: boolean;
  guestsCanSeeOtherGuests?: boolean;
}

export interface DeleteEventInput {
  eventId: string;
  calendarId?: string;
  sendUpdates?: CalendarSendUpdates;
}

export interface ListEventInstancesInput {
  calendarId?: string;
  eventId: string;
  timeMin?: string;
  timeMax?: string;
  timeZone?: string;
  maxResults?: number;
  pageToken?: string;
  showDeleted?: boolean;
  maxAttendees?: number;
  originalStart?: string;
}

export interface MoveEventInput {
  calendarId?: string;
  eventId: string;
  destination: string;
  sendUpdates?: CalendarSendUpdates;
}

export interface RemoveAttendeeInput {
  eventId: string;
  calendarId?: string;
  attendeeEmail: string;
}

export interface FreeBusyQueryInput {
  timeMin: string;
  timeMax: string;
  items: string[];
  timeZone?: string;
  groupExpansionMax?: number;
  calendarExpansionMax?: number;
}

export interface FindFreeSlotsInput {
  items?: string[];
  timeMin?: string;
  timeMax?: string;
  timezone?: string;
  groupExpansionMax?: number;
  calendarExpansionMax?: number;
}

export interface ListCalendarsInput {
  pageToken?: string;
  syncToken?: string;
  maxResults?: number;
  showHidden?: boolean;
  showDeleted?: boolean;
  minAccessRole?: CalendarMinAccessRole;
}

export interface GetCalendarInput {
  calendarId?: string;
}

export interface CreateCalendarInput {
  summary: string;
  description?: string;
  location?: string;
  timezone?: string;
}

export interface PatchCalendarInput {
  calendarId: string;
  summary?: string;
  description?: string;
  location?: string;
  timezone?: string;
}

export interface DeleteCalendarInput {
  calendarId: string;
}

/** The Google Calendar of the user, for one reply. What the tools give the model is what these return. */
export type CalendarAccess = {
  /** The primary calendar email address of the user. */
  account: string;
  listEvents: (input: ListEventsInput) => Promise<unknown>;
  listAllCalendarEvents: (input: ListAllCalendarEventsInput) => Promise<unknown>;
  findEvents: (input: FindEventsInput) => Promise<unknown>;
  getEvent: (input: GetEventInput) => Promise<unknown>;
  createEvent: (input: CreateEventInput) => Promise<unknown>;
  quickAddEvent: (input: QuickAddEventInput) => Promise<unknown>;
  updateEvent: (input: UpdateEventInput) => Promise<unknown>;
  patchEvent: (input: PatchEventInput) => Promise<unknown>;
  deleteEvent: (input: DeleteEventInput) => Promise<unknown>;
  listEventInstances: (input: ListEventInstancesInput) => Promise<unknown>;
  moveEvent: (input: MoveEventInput) => Promise<unknown>;
  removeAttendee: (input: RemoveAttendeeInput) => Promise<unknown>;
  freeBusyQuery: (input: FreeBusyQueryInput) => Promise<unknown>;
  findFreeSlots: (input: FindFreeSlotsInput) => Promise<unknown>;
  listCalendars: (input: ListCalendarsInput) => Promise<unknown>;
  getCalendar: (input: GetCalendarInput) => Promise<unknown>;
  createCalendar: (input: CreateCalendarInput) => Promise<unknown>;
  patchCalendar: (input: PatchCalendarInput) => Promise<unknown>;
  deleteCalendar: (input: DeleteCalendarInput) => Promise<unknown>;
};

export const calendarAccessSchema = z.custom<CalendarAccess>();
