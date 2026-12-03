/// Seconds since service-day midnight as "H:MM". Times after midnight read
/// past 24:00.
export function clock(secs: number | null | undefined): string {
  if (secs == null) return "—";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}`;
}

export function mins(secs: number | null | undefined): string {
  return secs == null ? "—" : String(Math.round(secs / 60));
}

export function count(n: number | null | undefined): string {
  return n == null ? "—" : n.toLocaleString();
}

export function fixed(n: number | null | undefined, digits = 1): string {
  return n == null
    ? "—"
    : n.toLocaleString(undefined, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
}

export function change(a: string, b: string): string {
  return a === b ? b : `${a} → ${b}`;
}

export function parseClock(text: string): number | null {
  const m = text.trim().match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : null;
}

export function spansText(
  spans: { start: string; end: string; days: number }[],
): string {
  return spans
    .map((s) =>
      s.start === s.end ? s.start : `${s.start} – ${s.end} (${s.days} days)`,
    )
    .join(", ");
}

export function issueWords(item: object): { kind: string; detail: string } {
  if ("kind" in item && typeof item.kind === "string") {
    const { kind, ...rest } = item as Record<string, unknown>;
    return issueWords({ [kind as string]: rest });
  }
  const [tag, body] = Object.entries(item)[0] ?? ["", {}];
  const f = (body ?? {}) as Record<string, unknown>;
  const secs = (k: string) =>
    typeof f[k] === "number" ? (f[k] as number) : null;
  const kind = tag.replace(/_/g, " ");
  switch (tag) {
    case "block_infeasible":
      return {
        kind,
        detail: `Block ${f.block}: trip ${f.trip} arrives at ${clock(secs("arrival_secs"))}, after its next trip ${f.next} leaves at ${clock(secs("start_secs"))}. One bus cannot run both.`,
      };
    case "layover_infeasible":
      return {
        kind,
        detail: `Block ${f.block}: the wait before trip ${f.next} (leaves ${clock(secs("start_secs"))}) is ${mins(secs("gap_secs"))} min; ${mins(secs("required_secs"))} min is required there.`,
      };
    case "stop_not_in_service": {
      // The stops document's status over the plan's dates.
      const status =
        typeof f.status === "string"
          ? f.status.replace(/_/g, " ")
          : "not there yet";
      const when =
        typeof f.until === "string"
          ? `from ${f.from} until ${f.until}`
          : `from ${f.from} on`;
      return {
        kind,
        detail: `The plan stops at ${f.stop}, which is ${status} ${when}, as the stops record has it.`,
      };
    }
    case "stop_far_from_line":
      return {
        kind,
        detail: `Stop ${f.stop} is ${f.off_m} m from the line of ${f.pattern} (stop ${(secs("index") ?? 0) + 1}). Stop serving it, or move it on the stops page.`,
      };
    case "unassigned_trips":
      return {
        kind,
        detail: `${f.trips} ${f.trips === 1 ? "trip" : "trips"} of ${f.pattern_trips} ${f.trips === 1 ? "is" : "are"} on no block, so no vehicle is counted for ${f.trips === 1 ? "it" : "them"}.`,
      };
    case "no_service_in_plan_period":
      return {
        kind,
        detail: `${f.plan_name} picks on ${f.effective_from}, and no service type runs from that day. Fork with a "runs through" date to carry the calendar.`,
      };
  }
  const detail = Object.entries(f)
    .map(
      ([k, v]) =>
        `${k.replace(/_/g, " ")} ${typeof v === "object" ? JSON.stringify(v) : v}`,
    )
    .join(", ");
  return { kind, detail };
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function weekdaysText(days: boolean[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < 7) {
    if (!days[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < 7 && days[j + 1]) j++;
    parts.push(
      j - i >= 2
        ? `${DAY_NAMES[i]}–${DAY_NAMES[j]}`
        : DAY_NAMES.slice(i, j + 1).join(", "),
    );
    i = j + 1;
  }
  return parts.join(", ") || "no day";
}

/// The shade of a longest wait in seconds, from 0 to 1. It is 1 at a wait of
/// 10 minutes or less and 0 at 75 minutes or more. The page chose these
/// bounds, and no standard sets them.
export const waitStrength = (secs: number) =>
  Math.max(0, Math.min(1, (75 * 60 - secs) / (65 * 60)));
