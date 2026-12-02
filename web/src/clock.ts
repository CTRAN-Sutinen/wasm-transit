// The zone is the agency's (the manifest's `timezone`), never the
// device's. The agent runner (`tools/caps-run.mjs`) reads `$TODAY`,
// `$NOW_SECS`, and the zone of a network it sees through this file too. It has no imports, so
// `node --test web/src/clock.test.mjs` runs it bare.
//
// Seconds count from noon minus 12 h on the date (the GTFS anchor), which
// is midnight except on the days the clocks change. The hour of a
// fall-back day before its anchor clamps to 0, because seconds cross
// every boundary unsigned. `previousClock` answers that hour truly.

export type ServiceClock = { date: string; secs: number };

export function serviceClock(nowMs: number, zone?: string): ServiceClock {
  const tz = known(zone);
  const [y, m, d] = wall(nowMs, tz);
  const secs = Math.floor((nowMs - anchor(y, m, d, tz)) / 1000);
  return { date: isoDate(y, m, d), secs: Math.max(0, secs) };
}

// The previous service date at the same instant, so a board can read the
// after-midnight trips that are still leaving. `length_secs` is 90000 the
// night the clocks go back and 82800 going forward.
export type PreviousClock = {
  date: string;
  from_secs: number;
  length_secs: number;
};

export function previousClock(nowMs: number, zone?: string): PreviousClock {
  const tz = known(zone);
  const [y, m, d] = wall(nowMs, tz);
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  const [py, pm, pd] = [
    prev.getUTCFullYear(),
    prev.getUTCMonth() + 1,
    prev.getUTCDate(),
  ];
  const start = anchor(py, pm, pd, tz);
  return {
    date: isoDate(py, pm, pd),
    from_secs: Math.floor((nowMs - start) / 1000),
    length_secs: Math.round((anchor(y, m, d, tz) - start) / 1000),
  };
}

// The unix seconds of a calendar day's start and of the next day's start in
// the zone: the first instant whose wall clock is on the date. Midnight can
// be missing from the wall clock (a zone that jumps 00:00 to 01:00), so the
// start is found by search, not by the GTFS anchor.
export function dayBoundsSecs(date: string, zone?: string): [number, number] {
  const tz = known(zone);
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return [
    dayStartSecs(y, m, d, tz),
    dayStartSecs(
      next.getUTCFullYear(),
      next.getUTCMonth() + 1,
      next.getUTCDate(),
      tz,
    ),
  ];
}

export function zonedParts(
  unix: number,
  zone: string | undefined,
): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(unix * 1000));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

export function zonedUnix(
  date: string,
  time: string,
  zone: string | undefined,
): number {
  const guess = Date.parse(`${date}T${time || "00:00"}:00Z`) / 1000;
  const seen = zonedParts(guess, zone);
  const offset = Date.parse(`${seen.date}T${seen.time}:00Z`) / 1000 - guess;
  return guess - offset;
}

// The UTC day numbers of each month's first day after `from`, while below
// `to`. Calendar arithmetic for a day axis, not a zone.
export function monthStartDays(from: number, to: number): number[] {
  const start = new Date(from * 86_400_000);
  const d = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
  );
  const out: number[] = [];
  while (d.getTime() / 86_400_000 < to) {
    out.push(d.getTime() / 86_400_000);
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

// The agency's zone as an answer states it: an import's or a document
// answer's `timezone`, or a network's one operators' zone. Null when it
// names none, or more than one.
export function zoneOf(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.timezone === "string") return v.timezone;
  if (v.kind === "network" && v.operators && typeof v.operators === "object") {
    const zones = new Set<string>();
    for (const o of Object.values(v.operators as Record<string, { timezone?: unknown }>))
      if (typeof o?.timezone === "string" && o.timezone) zones.add(o.timezone);
    return zones.size === 1 ? [...zones][0] : null;
  }
  for (const field of ["network", "document"]) {
    const inner = v[field] as { kind?: unknown } | undefined;
    if (inner?.kind === "network") return zoneOf(inner);
  }
  return null;
}

function anchor(y: number, m: number, d: number, tz?: string): number {
  return zonedUtc(y, m, d, 12, tz) - 43_200_000;
}

// Every zone's offset lies within [-12 h, +14 h], so a day's wall clock is
// before its date one day early and after it one day late: the search range
// is safe.
function dayStartSecs(y: number, m: number, d: number, tz?: string): number {
  const day = isoDate(y, m, d);
  const onDay = (sec: number) => {
    const [wy, wm, wd] = wall(sec * 1000, tz);
    return isoDate(wy, wm, wd) >= day;
  };
  const midnight = Date.UTC(y, m - 1, d) / 1000;
  let lo = midnight - 86_400;
  let hi = midnight + 2 * 86_400;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (onDay(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

function isoDate(y: number, m: number, d: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${y}-${pad(m)}-${pad(d)}`;
}

function known(zone?: string): string | undefined {
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

function wall(ms: number, tz?: string): number[] {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(ms);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return [
    get("year"),
    get("month"),
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  ];
}

function offset(ms: number, tz?: string): number {
  const [y, m, d, h, mi, s] = wall(ms, tz);
  return Date.UTC(y, m - 1, d, h, mi, s) - (ms - (((ms % 1000) + 1000) % 1000));
}

// Noon is never in a clock change, so one correction settles it.
function zonedUtc(
  y: number,
  m: number,
  d: number,
  h: number,
  tz?: string,
): number {
  const guess = Date.UTC(y, m - 1, d, h);
  const first = guess - offset(guess, tz);
  return guess - offset(first, tz);
}
