import {
  asInput,
  type CardContext,
  type Description,
  type Facts,
  find,
  guestsIn,
  type Input,
  listOf,
  lookUp,
  NOT_FOUND,
  numberOf,
  people,
  seek,
  textOf,
  warningsAbout,
} from "./values.ts";
import { endAfter, repeatsOf, whenIn, whenOf } from "./when.ts";

const ANSWERS: Record<string, string> = { accepted: "Yes", declined: "No", tentative: "Maybe", needsAction: "Not yet" };
const SEEN_BY: Record<string, string> = { public: "Everybody who can see the calendar", private: "Only the guests", confidential: "Only the guests" };

export async function describeEvent(tool: string, input: Input, context: CardContext): Promise<Description> {
  if (tool.endsWith("_calendar")) return describeCalendar(tool, input, context);
  const { plugins, timeZone } = context;
  const calendarId = textOf(input.calendarId) ?? undefined;
  const eventId = textOf(input.eventId);
  const [facts, calendar, destination] = await Promise.all([
    eventId ? lookUp(plugins.calendar?.getEvent({ eventId, calendarId, timeZone })) : null,
    nameOfCalendar(calendarId, context),
    nameOfCalendar(textOf(input.destination) ?? undefined, context),
  ]);
  if (tool === "quick_add_event") {
    return { details: [{ label: "Event", value: textOf(input.text) }, { label: "Calendar", value: calendar }] };
  }

  const isDeleting = tool === "delete_event" || input.status === "cancelled";
  const title = find(facts, "summary");
  const newTitle = textOf(input.summary);
  const guests = guestsIn(input);
  const before = invitedTo(facts);
  const gone = Array.isArray(input.attendees) ? before.filter((guest) => !guests.includes(guest)) : [];
  const start = textOf(input.startDatetime) ?? textOf(input.startDate) ?? textOf(input.startTime);
  const end = textOf(input.endDatetime) ?? textOf(input.endDate) ?? textOf(input.endTime);
  const length = (numberOf(input.eventDurationHour) ?? 0) * 60 + (numberOf(input.eventDurationMinutes) ?? 0);
  const { when, forUser } = whenIn(start, end ?? endAfter(start, length), textOf(input.timezone), timeZone);
  const known = facts && whenOf(timeIn(seek(facts, "start")), timeIn(seek(facts, "end")), timeZone);
  const series = repeatsOf(seek(facts, "recurrence"));

  return {
    details: [
      { label: "Event", value: title ?? newTitle ?? (eventId ? NOT_FOUND : null) },
      { label: "New name", value: title && newTitle !== title ? newTitle : null },
      { label: "When", value: start ? null : known },
      { label: known ? "New time" : "When", value: when },
      { label: "New end", value: start ? null : whenOf(end, null, timeZone) },
      { label: "For you", value: forUser },
      { label: "Repeats", value: repeatsOf(input.recurrence) ?? series ?? (Array.isArray(input.recurrence) ? "Not any more" : null) },
      { label: "Calendar", value: calendar },
      { label: "To calendar", value: destination },
      { label: "Place", value: textOf(input.location) },
      { ...people("Guests", guests), ...(Array.isArray(input.attendees) && guests.length === 0 && { value: "Nobody" }) },
      people("No longer", gone),
      { label: "Guest", value: textOf(input.attendeeEmail) },
      { label: "Your answer", value: ANSWERS[textOf(input.rsvpResponse) ?? ""] ?? null },
      { label: "Meet link", value: input.createMeetingRoom === true ? "Yes" : null },
      { label: "Seen by", value: SEEN_BY[textOf(input.visibility) ?? ""] ?? null },
      { label: "Status", value: input.status === "tentative" ? "Not fixed yet" : null },
      { label: "Guests can", value: input.guestsCanModify === true ? "Change the event" : null },
    ],
    text: textOf(input.description),
    warnings: [
      series !== null && seek(facts, "recurringEventId") === undefined && aboutSeries(isDeleting),
      ...warningsAbout(guests, plugins),
    ],
    hint: aboutMails(input, { isDeleting, hasGuests: guests.length > 0 || before.length > 0, isNew: eventId === null }),
  };
}

function aboutSeries(isDeleting: boolean): string {
  return isDeleting ? "This is the whole series. Every time it comes is deleted, also those that are over." : "This is for every time that it comes.";
}

function aboutMails({ sendUpdates }: Input, { isDeleting, hasGuests, isNew }: { isDeleting: boolean; hasGuests: boolean; isNew: boolean }): string | null {
  if (!hasGuests) return null;
  if (sendUpdates === "none") return "Google does not tell the guests.";
  // Composio has all of them told of a new one, and leaves the rest to Google.
  return isDeleting ? "Google tells the guests." : isNew ? "Google mails the guests." : "Google may mail the guests.";
}

async function describeCalendar(tool: string, input: Input, { plugins }: CardContext): Promise<Description> {
  const calendarId = textOf(input.calendarId) ?? undefined;
  const facts = tool === "create_calendar" ? null : await lookUp(plugins.calendar?.getCalendar({ calendarId }));
  const name = find(facts, "summary");
  return {
    details: [
      { label: "Calendar", value: name ?? (tool === "create_calendar" ? textOf(input.summary) : NOT_FOUND) },
      { label: "New name", value: tool === "create_calendar" ? null : textOf(input.summary) },
      { label: "Place", value: textOf(input.location) },
      { label: "Time zone", value: textOf(input.timezone) },
    ],
    text: textOf(input.description),
    warnings: [tool === "delete_calendar" && "All events in it are deleted too. This cannot be taken back."],
  };
}

/** Null for their own one, which goes without saying. */
async function nameOfCalendar(calendarId: string | undefined, { plugins }: CardContext): Promise<string | null> {
  if (!calendarId || calendarId === "primary" || calendarId.toLowerCase() === plugins.calendar?.account.toLowerCase()) return null;
  return find(await lookUp(plugins.calendar?.getCalendar({ calendarId })), "summary") ?? calendarId;
}

/** Everybody but the user. */
function invitedTo(facts: Facts): string[] {
  return listOf(seek(facts, "attendees")).map(asInput).flatMap(({ email, self }) => (self === true ? [] : (textOf(email) ?? [])));
}

function timeIn(value: unknown): string | null {
  const time = asInput(value);
  return textOf(time.dateTime) ?? textOf(time.date) ?? textOf(value);
}
