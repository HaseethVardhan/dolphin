import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isRepeatRule, movedRule, nextOccurrence, onClockOf } from "./repeat-rule.ts";

const INDIA = "Asia/Kolkata";
const next = (rule: string, dueAt: string, { after = dueAt, timezone = INDIA } = {}) =>
  nextOccurrence(rule, new Date(dueAt), new Date(after), timezone);
const nextAt = (...args: Parameters<typeof next>) => next(...args)?.dueAt.getTime() ?? null;
const at = (time: string) => new Date(time).getTime();

describe("repeat rules", () => {
  it("counts the days of the user, not those of UTC", () => {
    // Early on a Monday in India it is still Sunday in UTC.
    assert.equal(nextAt("FREQ=WEEKLY;BYDAY=MO", "2026-12-28T05:00:00+05:30"), at("2027-01-04T05:00:00+05:30"));
    assert.equal(nextAt("FREQ=MONTHLY;BYMONTHDAY=1", "2026-12-01T03:00:00+05:30"), at("2027-01-01T03:00:00+05:30"));
    assert.equal(nextAt("RRULE:FREQ=DAILY;BYHOUR=8;BYMINUTE=0", "2026-12-28T08:00:00+05:30"), at("2026-12-29T08:00:00+05:30"));
    assert.equal(
      nextAt("FREQ=WEEKLY;BYDAY=MO", "2026-12-28T20:00:00-05:00", { timezone: "America/New_York" }),
      at("2027-01-04T20:00:00-05:00"),
    );
  });

  it("stays at the same hour when the clocks change", () => {
    assert.equal(
      nextAt("FREQ=DAILY", "2027-03-13T08:00:00-05:00", { timezone: "America/New_York" }),
      at("2027-03-14T08:00:00-04:00"),
    );
  });

  it("goes back to its hour after a day that does not have it", () => {
    const timezone = "America/New_York";
    const moved = next("FREQ=DAILY", "2027-03-13T02:30:00-05:00", { timezone });
    assert.equal(moved?.dueAt.getTime(), at("2027-03-14T03:30:00-04:00"));
    assert.equal(nextAt(moved.repeatRule, moved.dueAt.toISOString(), { timezone }), at("2027-03-15T02:30:00-04:00"));
  });

  it("does not come again in the hour that the clocks repeat", () => {
    const after = "2027-11-07T01:00:30-05:00";
    assert.equal(
      nextAt("FREQ=DAILY", "2027-11-07T01:59:00-04:00", { after, timezone: "America/New_York" }),
      at("2027-11-08T01:59:00-05:00"),
    );
  });

  it("goes on after now when some were missed", () => {
    const after = "2026-12-31T09:00:00+05:30";
    assert.equal(nextAt("FREQ=DAILY", "2026-12-28T08:00:00.250+05:30", { after }), at("2027-01-01T08:00:00+05:30"));
  });

  it("ends when it should", () => {
    const second = next("FREQ=DAILY;COUNT=3", "2026-12-28T08:00:00+05:30");
    assert.equal(second?.repeatRule, "FREQ=DAILY;COUNT=2");
    const third = next(second.repeatRule, second.dueAt.toISOString());
    assert.equal(third?.dueAt.getTime(), at("2026-12-30T08:00:00+05:30"));
    assert.equal(next(third.repeatRule, third.dueAt.toISOString()), null);
    // Until a day means that day too, and a time in UTC is one.
    assert.equal(nextAt("FREQ=DAILY;UNTIL=20261229", "2026-12-28T08:00:00+05:30"), at("2026-12-29T08:00:00+05:30"));
    assert.equal(nextAt("FREQ=DAILY;UNTIL=20261229T023000Z", "2026-12-28T08:00:00+05:30"), at("2026-12-29T08:00:00+05:30"));
    assert.equal(nextAt("FREQ=DAILY;UNTIL=20261229T022900Z", "2026-12-28T08:00:00+05:30"), null);
  });

  it("comes on the last day of a month that is shorter", () => {
    const daysOf = (rule: string, dueAt: string, times: number) => {
      const days: string[] = [];
      for (let from = { dueAt: new Date(dueAt), repeatRule: rule }; days.length < times; ) {
        const following = nextOccurrence(from.repeatRule, from.dueAt, from.dueAt, INDIA);
        if (!following) break;
        days.push(following.dueAt.toLocaleDateString("en-GB", { timeZone: INDIA }));
        from = following;
      }
      return days;
    };
    const ends = ["28/02/2027", "31/03/2027", "30/04/2027", "31/05/2027"];
    assert.deepEqual(daysOf("FREQ=MONTHLY", "2027-01-31T09:00:00+05:30", 4), ends);
    assert.deepEqual(daysOf("FREQ=MONTHLY;BYMONTHDAY=31;COUNT=3", "2027-01-31T09:00:00+05:30", 4), ends.slice(0, 2));
    assert.deepEqual(daysOf("FREQ=MONTHLY;BYMONTHDAY=30", "2027-01-30T09:00:00+05:30", 3), ["28/02/2027", "30/03/2027", "30/04/2027"]);
    assert.deepEqual(daysOf("FREQ=YEARLY", "2028-02-29T09:00:00+05:30", 4), ["28/02/2029", "28/02/2030", "28/02/2031", "29/02/2032"]);
    // What is said by the day of the week, or is on every month's calendar, stays as it is.
    assert.deepEqual(daysOf("FREQ=MONTHLY;BYDAY=-1FR", "2027-01-29T09:00:00+05:30", 2), ["26/02/2027", "26/03/2027"]);
    assert.deepEqual(daysOf("FREQ=MONTHLY", "2027-01-15T09:00:00+05:30", 2), ["15/02/2027", "15/03/2027"]);
  });

  it("lets the new day of a reminder that is moved win over the one in its rule", () => {
    const move = (rule: string, to: string) => movedRule(rule, new Date("2027-01-31T09:00:00+05:30"), new Date(to), INDIA);
    const ends = "FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1";
    assert.equal(move(ends, "2027-02-05T09:00:00+05:30"), "FREQ=MONTHLY");
    assert.equal(move(ends, "2027-01-31T10:00:00+05:30"), ends);
    assert.equal(move("FREQ=MONTHLY;BYMONTHDAY=1", "2027-02-05T09:00:00+05:30"), "FREQ=MONTHLY");
    assert.equal(move("FREQ=MONTHLY;BYMONTHDAY=1,15", "2027-02-05T09:00:00+05:30"), "FREQ=MONTHLY;BYMONTHDAY=1,15");
    assert.equal(move("FREQ=MONTHLY;BYDAY=-1FR", "2027-02-05T09:00:00+05:30"), "FREQ=MONTHLY;BYDAY=-1FR");
  });

  it("shows the same time on another clock", () => {
    assert.equal(onClockOf(new Date("2027-06-10T08:00:00+05:30"), INDIA, "Europe/London").getTime(), at("2027-06-10T08:00:00+01:00"));
  });

  it("takes one that cannot be read for one that is over", () => assert.equal(next("weekly", "2026-12-28T08:00:00+05:30"), null));

  it("knows what it can read", () => {
    for (const rule of ["FREQ=DAILY", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "FREQ=HOURLY;INTERVAL=2", "FREQ=DAILY;INTERVAL=2;BYHOUR=9;BYMINUTE=0", "FREQ=HOURLY;BYHOUR=9,10,11", "FREQ=DAILY;BYHOUR=9,13,21;BYMINUTE=0"]) assert.ok(isRepeatRule(rule), rule);
    for (const rule of ["every day", "daily", "FREQ=OFTEN", "INTERVAL=2", "FREQ=MINUTELY"]) assert.ok(!isRepeatRule(rule), rule);
    assert.ok(isRepeatRule("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29"));
  });

  it("comes once an hour at most, however that is said", () => {
    const minutes = Array.from({ length: 60 }, (_, minute) => minute).join();
    for (const rule of [`FREQ=HOURLY;BYMINUTE=${minutes}`, "FREQ=HOURLY;BYMINUTE=0,30", "FREQ=HOURLY;BYSECOND=0,30", `FREQ=DAILY;BYHOUR=9;BYMINUTE=${minutes}`]) {
      assert.ok(!isRepeatRule(rule), rule);
    }
  });

  it("does not keep the server busy with a rule that never comes, or too often", () => {
    const startedAt = Date.now();
    for (const rule of [
      "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30",
      "FREQ=HOURLY;BYMONTH=2;BYMONTHDAY=30",
      "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30;COUNT=5",
      "FREQ=DAILY;COUNT=100000000",
      "FREQ=DAILY;INTERVAL=0",
      "FREQ=DAILY;INTERVAL=7;BYDAY=MO,TU",
      "FREQ=HOURLY;INTERVAL=24;BYHOUR=5",
      "FREQ=HOURLY;BYHOUR=24",
      "FREQ=HOURLY;BYHOUR=-1",
      "FREQ=DAILY;BYMONTH=13",
      "FREQ=DAILY;COUNT=1000;BYMONTH=2;BYMONTHDAY=29;BYDAY=MO",
    ]) {
      assert.ok(!isRepeatRule(rule), rule);
    }
    assert.ok(Date.now() - startedAt < 500);
  });

  it("never holds the server up, whatever the rule and however long ago it began", () => {
    // Loading and compiling `rrule` takes longer than most of these.
    nextAt("FREQ=DAILY", "2026-12-28T08:00:00+05:30");
    const now = "2026-12-28T08:00:00+05:30";
    for (const [rule, dueAt, isThere] of [
      ["FREQ=DAILY;COUNT=1000;BYMONTH=2;BYMONTHDAY=29", now, true],
      ["FREQ=HOURLY;COUNT=1000;BYMONTH=2;BYMONTHDAY=29;BYHOUR=5", now, true],
      ["FREQ=WEEKLY;BYSETPOS=9", now, false],
      ["FREQ=MONTHLY;BYDAY=6MO", now, false],
      ["FREQ=MONTHLY;INTERVAL=2;BYMONTH=2", "2027-01-04T08:00:00+05:30", false],
      ["FREQ=HOURLY", "1000-01-01T00:00:00Z", false],
      ["FREQ=DAILY", "1000-01-01T00:00:00Z", false],
      ["FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;BYHOUR=1,2,3,4,5,6,7,8,9,10,11,12", "2022-01-01T00:00:00Z", true],
      ["FREQ=YEARLY", "1960-05-04T09:00:00+05:30", true],
      ["FREQ=YEARLY", "0001-01-01T00:00:00Z", false],
    ] as const) {
      const startedAt = performance.now();
      const isRule = isRepeatRule(rule);
      const found = nextAt(rule, dueAt, { after: dueAt > now ? dueAt : now });
      const ms = performance.now() - startedAt;
      assert.ok(ms < 100, `${rule} from ${dueAt} took ${Math.round(ms)} ms, valid: ${isRule}`);
      assert.equal(found !== null, isThere, `${rule} from ${dueAt}`);
    }
  });
});
