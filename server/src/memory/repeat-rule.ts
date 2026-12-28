import rrulePkg, { type Options } from "rrule";
import { Temporal } from "temporal-polyfill";

const { RRule } = rrulePkg;

interface Occurrence {
  dueAt: Date;
  /** The rule from there on. One that ends after a number of times has fewer left. */
  repeatRule: string;
}

const MOST_TIMES = 1_000;
const FREQUENCIES = [RRule.HOURLY, RRule.DAILY, RRule.WEEKLY, RRule.MONTHLY, RRule.YEARLY];
const LONGEST_MONTHS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DAY_MS = 24 * 60 * 60_000;
/**
 * `rrule` goes on looking until the year 9999, and the whole server waits for it. After 400 years the calendar begins
 * again with the same days of the week, so it is asked about a time shortly before that, where it gives up soon.
 */
const AHEAD_MS = 19 * 146_097 * DAY_MS;
/** Every time since then is counted. A birthday can be long ago. */
const longestAgoMs = (freq: number | undefined) =>
  DAY_MS * (freq === RRule.HOURLY ? 60 : freq === RRule.YEARLY ? 130 * 366 : 5 * 366);

/** Whether we can tell when it comes next. More often than every hour is no reminder. */
export function isRepeatRule(repeatRule: string): boolean {
  try {
    const options = RRule.parseString(clean(repeatRule));
    const { freq, count, interval } = options;
    if (freq === undefined || !FREQUENCIES.includes(freq)) return false;
    if ((count ?? 1) < 1 || (count ?? 1) > MOST_TIMES || (interval ?? 1) < 1) return false;
    return !isTooOften(options) && nextOccurrence(repeatRule, new Date(), new Date(0), "UTC") !== null;
  } catch {
    return false;
  }
}

/** Every hour can be told in many ways, such as every day with a list of hours and minutes. */
function isTooOften({ freq, byhour, byminute, bysecond }: Partial<Options>): boolean {
  const countOf = (part: number | number[] | null | undefined) => Math.max(1, [part ?? []].flat().length);
  const anHour = countOf(byminute) * countOf(bysecond);
  return freq === RRule.HOURLY ? anHour > 1 : countOf(byhour) * anHour > 24;
}

/**
 * A day that is not there, like 30 February, is refused, and so are parts that hardly anyone uses and that can rule
 * each other out, like every 7 days on a Tuesday, from a Monday.
 */
function mayNeverCome(options: Partial<Options>): boolean {
  const { freq = RRule.DAILY, interval, bymonth, bymonthday, byweekday, byhour, byminute, bysecond } = options;
  const { byyearday, byweekno, bysetpos, byeaster } = options;
  if ([byyearday, byweekno, byeaster].some((part) => part !== undefined && part !== null)) return true;
  const isWithin = (part: number | number[] | null | undefined, from: number, to: number) =>
    [part ?? []].flat().every((value) => value >= from && value <= to);
  if (!isWithin(byhour, 0, 23) || !isWithin(byminute, 0, 59) || !isWithin(bysecond, 0, 59) || !isWithin(bymonth, 1, 12)) return true;
  if (byweekday && bymonthday) return true;
  const isHourly = freq === RRule.HOURLY;
  const isShort = freq === RRule.DAILY || isHourly;
  if (bysetpos && freq !== RRule.MONTHLY && freq !== RRule.YEARLY) return true;
  if (isShort && (interval ?? 1) > 1 && (byweekday || bymonth || bymonthday || (isHourly && byhour))) return true;
  const days = [bymonthday ?? []].flat();
  const months = [bymonth ?? []].flat();
  const longest = Math.max(...(months.length > 0 ? months : [1]).map((month) => LONGEST_MONTHS[month - 1] ?? 0));
  return days.length > 0 && days.every((day) => Math.abs(day) > longest || day === 0);
}

/**
 * When an RFC 5545 rule comes next after `after`, on the clock of the user: Monday at 5 in India is still
 * Sunday in UTC, and 8 o'clock stays 8 o'clock when the clocks change. Null when it is over, cannot be read, or began
 * too long ago to count.
 */
export function nextOccurrence(repeatRule: string, dueAt: Date, after: Date, timezone: string): Occurrence | null {
  let rule: string;
  let options: Partial<Options>;
  try {
    rule = withMonthEnds(repeatRule, dueAt, timezone);
    options = RRule.parseString(rule);
  } catch {
    // Rules were not always checked before they were saved. One like that comes once.
    return null;
  }
  // Some of these `rrule` would look for without an end.
  if (mayNeverCome(options)) return null;
  if (after.getTime() - dueAt.getTime() > longestAgoMs(options.freq)) return null;
  const start = toClock(dueAt, timezone);
  start.setUTCMilliseconds(0);
  options.dtstart = ahead(start);
  options.tzid = null;
  if (options.until) {
    const { until } = options;
    const isInUtc = /UNTIL=\d{8}T\d{6}Z/i.test(rule);
    const isDay = !/UNTIL=\d{8}T/i.test(rule);
    options.until = ahead(isInUtc ? toClock(until, timezone) : isDay ? new Date(until.getTime() + DAY_MS - 1_000) : until);
  }

  // When the clocks go back, a later moment can show an earlier time, at which it has come already.
  const from = ahead(new Date(Math.max(toClock(after, timezone).getTime(), after > dueAt ? start.getTime() : 0)));
  let next = null as Date | null;
  let before = 0;
  // Not all of them: a thousand leap days are four thousand years.
  new RRule(options).all((time, index) => {
    if (time <= from) return true;
    next = new Date(time.getTime() - AHEAD_MS);
    before = index;
    return false;
  });
  if (!next) return null;
  if (options.count) rule = rule.replace(/COUNT=\d+/i, `COUNT=${options.count - before}`);
  return occurrenceAt(next, rule, options, timezone);
}

function ahead(time: Date): Date {
  return new Date(time.getTime() + AHEAD_MS);
}

/**
 * When the clocks go forward they leave out an hour, and what is due in it comes an hour later. The rule then
 * says which hour is meant, or it would come later from that day on.
 */
function occurrenceAt(clock: Date, repeatRule: string, { freq, byhour, byminute }: Partial<Options>, timezone: string): Occurrence {
  const dueAt = fromClock(clock, timezone);
  const isMoved = toClock(dueAt, timezone).getTime() !== clock.getTime();
  if (!isMoved || freq === RRule.HOURLY) return { dueAt, repeatRule };
  const hour = byhour === undefined ? `;BYHOUR=${clock.getUTCHours()}` : "";
  const minute = byminute === undefined ? `;BYMINUTE=${clock.getUTCMinutes()}` : "";
  return { dueAt, repeatRule: `${repeatRule}${hour}${minute}` };
}

/**
 * The rule for a reminder that is moved to `dueAt`, which then says when it comes. A time in the rule would win over it,
 * whether we put it there or the model did, and so would the day of the month. Several times a day are more than a time,
 * and stay.
 */
export function movedRule(repeatRule: string, before: Date | null, dueAt: Date, timezone: string): string {
  const rule = clean(repeatRule);
  if (/FREQ=HOURLY/i.test(rule)) return rule;
  const isOtherDay = before !== null && toClock(before, timezone).getUTCDate() !== toClock(dueAt, timezone).getUTCDate();
  const isOfDate = isOtherDay && !/BYDAY=/i.test(rule) && /BYMONTHDAY=(?:-?\d+(?:;|$)|28(?:,29)?(?:,30)?(?:,31)?;BYSETPOS=-1)/i.test(rule);
  return rule
    .split(";")
    .filter((part) => !/^BY(?:HOUR|MINUTE)=\d+$/i.test(part) && !(isOfDate && /^BY(?:MONTHDAY|SETPOS|MONTH)=/i.test(part)))
    .join(";");
}

/**
 * Every month from the 31st on means the last day where a month is shorter. By itself the rule leaves those months out,
 * and with them the rent of five months a year. The same for a birthday on 29 February.
 */
function withMonthEnds(repeatRule: string, dueAt: Date, timezone: string): string {
  const rule = clean(repeatRule);
  const { freq, bymonthday, bymonth, byweekday, bysetpos } = RRule.parseString(rule);
  const clock = toClock(dueAt, timezone);
  const days = [bymonthday ?? clock.getUTCDate()].flat();
  const months = [bymonth ?? clock.getUTCMonth() + 1].flat();
  const [day = 0] = days;
  if (byweekday || bysetpos || days.length > 1 || day < 29 || day > 31) return rule;
  const isLeapDay = freq === RRule.YEARLY && day === 29 && months.length === 1 && months[0] === 2;
  if (freq !== RRule.MONTHLY && !isLeapDay) return rule;
  const others = rule.split(";").filter((part) => !/^BYMONTHDAY=/i.test(part));
  if (isLeapDay && !bymonth) others.push("BYMONTH=2");
  const ends = [28, 29, 30, 31].filter((end) => end <= day);
  return [...others, `BYMONTHDAY=${ends.join()}`, "BYSETPOS=-1"].join(";");
}

/** The moment at which another clock shows what this one did. */
export function onClockOf(dueAt: Date, before: string, after: string): Date {
  return fromClock(toClock(dueAt, before), after);
}

function clean(repeatRule: string): string {
  return repeatRule.trim().replace(/^RRULE:/i, "");
}

/** What the clock of the user shows, as if that were UTC, because `rrule` counts in UTC only. */
function toClock(date: Date, timezone: string): Date {
  const shown = Temporal.Instant.fromEpochMilliseconds(date.getTime()).toZonedDateTimeISO(timezone).toPlainDateTime();
  return new Date(shown.toZonedDateTime("UTC").epochMilliseconds);
}

function fromClock(clock: Date, timezone: string): Date {
  const shown = Temporal.Instant.fromEpochMilliseconds(clock.getTime()).toZonedDateTimeISO("UTC").toPlainDateTime();
  return new Date(shown.toZonedDateTime(timezone).epochMilliseconds);
}
