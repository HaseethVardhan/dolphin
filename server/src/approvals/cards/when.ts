import rrule from "rrule";

const HERE = "Asia/Kolkata";
const DAY_MS = 86_400_000;
const WITH_OFFSET = /T.*(?:Z|[+-]\d\d:?\d\d)$/i;

/** A time as the clock on the wall shows it, as if that were UTC. */
type Clock = Date;

/** How far the clock of a zone is ahead of UTC then. Null for a zone that nobody knows. */
function aheadOf(zone: string, at: Date): number | null {
  try {
    return Date.parse(`${at.toLocaleString("sv-SE", { timeZone: zone }).replace(" ", "T")}Z`) - Math.floor(at.getTime() / 1_000) * 1_000;
  } catch {
    return null;
  }
}

function clockAt(at: Date, zone: string): Clock {
  return new Date(at.getTime() + (aheadOf(zone, at) ?? 0));
}

/** On the clock of the user when the time says how far it is from UTC, and otherwise as it is written. */
function clockOf(time: string, timeZone = HERE): Clock | null {
  const date = new Date(WITH_OFFSET.test(time) ? time : `${time.length === 10 ? `${time}T00:00:00` : time}Z`);
  if (Number.isNaN(date.getTime())) return null;
  return WITH_OFFSET.test(time) ? clockAt(date, timeZone) : date;
}

/** As people say it: `Sat, 2 Jan 2027, 1:00 pm to 2:00 pm`. */
export function whenOf(start?: string | null, end?: string | null, timeZone?: string): string | null {
  const from = start ? clockOf(start, timeZone) : null;
  if (!start || !from) return start ?? null;
  const to = end ? clockOf(end, timeZone) : null;
  if (/T/.test(start)) return spanOf(from, to);
  // Google gives the day after the last one.
  const last = to && new Date(to.getTime() - DAY_MS);
  return last && last > from ? `${dayOf(from)} to ${dayOf(last)}` : `${dayOf(from)}, all day`;
}

/**
 * The same for a time on the clock of another place, such as a call at one in New York: there, and for the user.
 * `forUser` is null when it is the same.
 */
export function whenIn(start: string | null, end: string | null, zone: string | null, timeZone = HERE): { when: string | null; forUser: string | null } {
  const same = { when: whenOf(start, end, timeZone), forUser: null };
  const from = start && zone && /T/.test(start) && !WITH_OFFSET.test(start) ? clockOf(start) : null;
  if (!from || !zone) return same;
  const instantOf = (clock: Clock) => new Date(clock.getTime() - (aheadOf(zone, new Date(clock.getTime() - (aheadOf(zone, clock) ?? 0))) ?? 0));
  const at = instantOf(from);
  if (aheadOf(zone, at) === aheadOf(timeZone, at)) return same;
  const to = end ? clockOf(end) : null;
  const place = zone.split("/").at(-1)?.replaceAll("_", " ");
  return { when: `${spanOf(from, to)} in ${place}`, forUser: spanOf(clockAt(at, timeZone), to && clockAt(instantOf(to), timeZone)) };
}

function dayOf(date: Clock): string {
  const weekday = date.toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "short" });
  return `${weekday}, ${date.toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })}`;
}

function spanOf(from: Clock, to: Clock | null): string {
  const hour = (date: Clock) => date.toLocaleTimeString("en-IN", { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
  if (!to) return `${dayOf(from)}, ${hour(from)}`;
  return `${dayOf(from)}, ${hour(from)} to ${dayOf(from) === dayOf(to) ? "" : `${dayOf(to)}, `}${hour(to)}`;
}

/** When the call gives a length instead of an end. */
export function endAfter(start: string | null, minutes: number): string | null {
  const from = start && /T\d\d:\d\d/.test(start) && minutes > 0 ? new Date(`${start.replace(/(?:Z|[+-]\d\d:?\d\d)$/i, "")}Z`) : null;
  if (!from || Number.isNaN(from.getTime())) return null;
  const offset = /(?:Z|[+-]\d\d:?\d\d)$/i.exec(start ?? "")?.[0] ?? "";
  return new Date(from.getTime() + minutes * 60_000).toISOString().slice(0, 19) + offset;
}

export function repeatsOf(lines: unknown): string | null {
  const rule = Array.isArray(lines) ? lines.find((line): line is string => typeof line === "string" && line.startsWith("RRULE")) : undefined;
  if (!rule) return null;
  try {
    const words = rrule.rrulestr(rule).toText();
    return words.charAt(0).toUpperCase() + words.slice(1);
  } catch {
    return rule;
  }
}
