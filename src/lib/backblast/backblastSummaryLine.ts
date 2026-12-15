/**
 * Pure helpers for the one-line backblast card summary:
 * "18 PAX · Q SeaLegs · Dec 15, 2026 · 5:30 AM".
 */

/** AO name -> day of week (as stored: 0 or 7 = Sunday) -> "HH:MM:SS" start time. */
export type ScheduleStartTimes = Record<string, Record<number, string>>;

export type ScheduleRow = {
  ao_name: string | null;
  day_of_week: number;
  start_time: string;
  is_active: boolean;
};

/**
 * Build the lookup from raw rows. Per AO and weekday an active row beats an
 * inactive one (retired times are used only when nothing active exists), then
 * the earliest start wins. Weekdays are normalized with % 7 so 0 and 7 are
 * both Sunday and row order never matters.
 */
export function buildScheduleStartTimes(rows: ScheduleRow[]): ScheduleStartTimes {
  const out: ScheduleStartTimes = {};
  const active: Record<string, boolean> = {};
  for (const r of rows) {
    if (!r.ao_name || !r.start_time || !Number.isFinite(r.day_of_week)) continue;
    const dow = ((r.day_of_week % 7) + 7) % 7;
    const key = `${r.ao_name}\u0000${dow}`;
    const current = out[r.ao_name]?.[dow];
    const wins =
      current === undefined ||
      (r.is_active && !active[key]) ||
      (r.is_active === !!active[key] && r.start_time < current);
    if (!wins) continue;
    (out[r.ao_name] ??= {})[dow] = r.start_time;
    active[key] = r.is_active;
  }
  return out;
}

export function buildBackblastDescription(ao: string | null, summaryLine: string): string {
  return [ao?.trim() || "F3 Marietta", summaryLine].filter(Boolean).join(" \u00B7 ") +
    (summaryLine ? "" : " backblast");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Ymd = { y: number; m: number; d: number };

/** Calendar parts of an event date without any timezone shift. */
function ymdFromEventDate(value: string | Date | null | undefined): Ymd | null {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // A date-only column parsed by a driver is local midnight; an ISO midnight is UTC midnight.
    const localMidnight = value.getHours() === 0 && value.getMinutes() === 0;
    return localMidnight
      ? { y: value.getFullYear(), m: value.getMonth() + 1, d: value.getDate() }
      : { y: value.getUTCFullYear(), m: value.getUTCMonth() + 1, d: value.getUTCDate() };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (!m) return null;
  const ymd = { y: +m[1], m: +m[2], d: +m[3] };
  return ymd.m >= 1 && ymd.m <= 12 && ymd.d >= 1 && ymd.d <= 31 ? ymd : null;
}

/** 0 = Sunday ... 6 = Saturday, or null when the date cannot be read. */
export function weekdayFromEventDate(value: string | Date | null | undefined): number | null {
  const ymd = ymdFromEventDate(value);
  return ymd ? new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d)).getUTCDay() : null;
}

/** "05:30:00" -> "5:30 AM". Unrecognized non-empty strings pass through. */
export function formatClockTime(value: string | null | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(raw);
  if (!m) return raw;
  const h = +m[1];
  if (h > 23) return raw;
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${suffix}`;
}

export function resolveStartTime(
  event: { event_time: string | null; ao_display_name: string | null; event_date: string | Date | null },
  schedule: ScheduleStartTimes | null | undefined,
): string | null {
  const explicit = formatClockTime(event.event_time);
  if (explicit) return explicit;
  const dow = weekdayFromEventDate(event.event_date);
  if (dow === null || !event.ao_display_name || !schedule) return null;
  const days = schedule[event.ao_display_name];
  if (!days) return null;
  return formatClockTime(days[dow] ?? days[dow + 7] ?? null);
}

export function formatSummaryDate(value: string | Date | null | undefined): string | null {
  const ymd = ymdFromEventDate(value);
  return ymd ? `${MONTHS[ymd.m - 1]} ${ymd.d}, ${ymd.y}` : null;
}

export function buildBackblastSummaryParts(parts: {
  paxCount: number | null;
  qName: string | null;
  eventDate: string | Date | null;
  time: string | null;
}): string[] {
  return [
    parts.paxCount != null ? `${parts.paxCount} PAX` : null,
    parts.qName ? `Q ${parts.qName}` : null,
    formatSummaryDate(parts.eventDate),
    parts.time,
  ].filter((p): p is string => !!p);
}

export function buildBackblastSummaryLine(parts: Parameters<typeof buildBackblastSummaryParts>[0]): string {
  return buildBackblastSummaryParts(parts).join(" \u00B7 ");
}
