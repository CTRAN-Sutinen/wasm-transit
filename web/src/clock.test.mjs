// Pins the service clock to the GTFS rule that a stop time counts from
// noon minus 12 h on the service date. In America/Los_Angeles the clocks
// go forward on 2026-03-08 and back on 2026-11-01.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayBoundsSecs, previousClock, serviceClock } from "./clock.ts";

const LA = "America/Los_Angeles";
const at = (iso) => Date.parse(iso);

test("an ordinary afternoon is the agency's date and seconds since midnight", () => {
  assert.deepEqual(serviceClock(at("2026-11-06T15:30:00-08:00"), LA), {
    date: "2026-11-06",
    secs: 55800,
  });
});

test("the agency's zone, not the device's: the same instant reads alike from any zone", () => {
  assert.deepEqual(serviceClock(at("2026-11-07T07:30:00Z"), LA), {
    date: "2026-11-06",
    secs: 84600,
  });
  assert.deepEqual(serviceClock(at("2026-11-07T07:30:00Z"), "Asia/Tokyo"), {
    date: "2026-11-07",
    secs: 59400,
  });
});

test("just after midnight is the new date", () => {
  assert.deepEqual(serviceClock(at("2026-11-07T00:30:00-08:00"), LA), {
    date: "2026-11-07",
    secs: 1800,
  });
});

test("spring forward: the day counts from noon minus 12h (23:00 the evening before)", () => {
  assert.deepEqual(serviceClock(at("2026-03-08T01:30:00-08:00"), LA), {
    date: "2026-03-08",
    secs: 9000,
  });
  assert.deepEqual(serviceClock(at("2026-03-08T03:00:00-07:00"), LA), {
    date: "2026-03-08",
    secs: 10800,
  });
  assert.deepEqual(serviceClock(at("2026-03-08T12:00:00-07:00"), LA), {
    date: "2026-03-08",
    secs: 43200,
  });
});

test("fall back: the day counts from noon minus 12h (01:00 PDT)", () => {
  assert.deepEqual(serviceClock(at("2026-11-01T01:30:00-07:00"), LA), {
    date: "2026-11-01",
    secs: 1800,
  });
  assert.deepEqual(serviceClock(at("2026-11-01T01:30:00-08:00"), LA), {
    date: "2026-11-01",
    secs: 5400,
  });
  assert.deepEqual(serviceClock(at("2026-11-01T12:00:00-08:00"), LA), {
    date: "2026-11-01",
    secs: 43200,
  });
  assert.deepEqual(serviceClock(at("2026-11-01T23:00:00-08:00"), LA), {
    date: "2026-11-01",
    secs: 82800,
  });
});

test("fall back: the hour before the anchor clamps to the day's start", () => {
  // Seconds cross the boundary unsigned. `previousClock` answers this
  // hour truly.
  assert.deepEqual(serviceClock(at("2026-11-01T00:30:00-07:00"), LA), {
    date: "2026-11-01",
    secs: 0,
  });
});

test("an unknown or absent zone reads the device's", () => {
  const now = at("2026-11-06T15:30:00Z");
  assert.deepEqual(
    serviceClock(now, "Not/AZone"),
    serviceClock(now, undefined),
  );
});

test("the previous date's clock: just after midnight it reads past 24:00", () => {
  assert.deepEqual(previousClock(at("2026-11-07T00:30:00-08:00"), LA), {
    date: "2026-11-06",
    from_secs: 88200,
    length_secs: 86400,
  });
  assert.deepEqual(previousClock(at("2026-11-06T15:30:00-08:00"), LA), {
    date: "2026-11-05",
    from_secs: 142200,
    length_secs: 86400,
  });
});

test("the previous date's clock across fall back: a 25-hour day, and the hour before the anchor", () => {
  assert.deepEqual(previousClock(at("2026-11-01T00:30:00-07:00"), LA), {
    date: "2026-10-31",
    from_secs: 88200,
    length_secs: 90000,
  });
});

test("the previous date's clock across spring forward: a 23-hour day", () => {
  assert.deepEqual(previousClock(at("2026-03-08T00:30:00-08:00"), LA), {
    date: "2026-03-07",
    from_secs: 88200,
    length_secs: 82800,
  });
});

// A day is the span from its first instant on the date to the first instant
// of the next date, in the zone.
test("a day starts at its first instant on the date: 00:00 on an ordinary day", () => {
  assert.deepEqual(dayBoundsSecs("2026-01-15", LA), [
    at("2026-01-15T08:00:00Z") / 1000,
    at("2026-01-16T08:00:00Z") / 1000,
  ]);
});

test("the instant before a day's start is on the previous date", () => {
  for (const [date, zone] of [
    ["2026-01-15", LA],
    ["2026-03-08", LA],
    ["2026-11-01", LA],
    ["2026-03-08", "America/Havana"],
    ["2019-09-08", "America/Santiago"],
  ]) {
    const [start] = dayBoundsSecs(date, zone);
    assert.equal(serviceClock((start - 1) * 1000, zone).date, prevDate(date));
    assert.equal(serviceClock(start * 1000, zone).date, date);
  }
});

test("consecutive dates abut: the end of D is the start of D+1", () => {
  const firsts = [
    "2026-03-07",
    "2026-03-08",
    "2026-10-31",
    "2026-11-01",
    "2026-06-01",
  ];
  for (const zone of [LA, "America/Havana", "Asia/Tokyo", undefined]) {
    for (const date of firsts) {
      const next = nextDate(date);
      const [, end] = dayBoundsSecs(date, zone);
      const [start] = dayBoundsSecs(next, zone);
      assert.equal(end, start, `${date} to ${next} in ${zone}`);
    }
  }
});

test("a day's length: Los Angeles spring forward is 23 h, fall back 25 h, a normal day 24 h", () => {
  const hours = (date, zone) => {
    const [start, end] = dayBoundsSecs(date, zone);
    return (end - start) / 3600;
  };
  assert.equal(hours("2026-03-08", LA), 23);
  assert.equal(hours("2026-11-01", LA), 25);
  assert.equal(hours("2026-06-01", LA), 24);
});

test("in UTC every day is 24 h", () => {
  for (const date of ["2026-03-08", "2026-11-01", "2026-06-01"]) {
    const [start, end] = dayBoundsSecs(date, "UTC");
    assert.equal(start, at(`${date}T00:00:00Z`) / 1000);
    assert.equal(end - start, 86_400);
  }
});

// America/Havana jumps from 00:00 to 01:00 on 2026-03-08 (Node's Intl: at
// 04:59:59Z the wall clock reads 23:59:59 on 03-07, and 05:00Z reads 01:00 on
// 03-08). No instant reads 00:00 that day, so the day starts at 05:00Z.
test("a zone whose midnight does not exist: the day starts at its first instant", () => {
  assert.deepEqual(dayBoundsSecs("2026-03-08", "America/Havana"), [
    at("2026-03-08T05:00:00Z") / 1000,
    at("2026-03-09T04:00:00Z") / 1000,
  ]);
});

// America/Santiago jumps from 00:00 to 01:00 on 2019-09-08 (at 04:00Z).
test("a second zone with a missing midnight: Santiago on 2019-09-08 starts at 04:00Z", () => {
  assert.equal(
    dayBoundsSecs("2019-09-08", "America/Santiago")[0],
    at("2019-09-08T04:00:00Z") / 1000,
  );
});

test("day bounds are whole seconds", () => {
  for (const [date, zone] of [
    ["2026-01-15", LA],
    ["2026-03-08", "America/Havana"],
    ["2019-09-08", "America/Santiago"],
    ["2026-11-01", "Asia/Kolkata"],
  ]) {
    for (const v of dayBoundsSecs(date, zone)) assert.ok(Number.isInteger(v));
  }
});

function prevDate(date) {
  return shiftDate(date, -1);
}

function nextDate(date) {
  return shiftDate(date, 1);
}

function shiftDate(date, days) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
