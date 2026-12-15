/**
 * Pure helpers for the one-line backblast card summary:
 * "18 PAX · Q SeaLegs · Dec 15, 2026 · 5:30 AM".
 */

/** AO name -> day of week (as stored: 0 or 7 = Sunday) -> "HH:MM:SS" start time. */
export type ScheduleStartTimes = Record<string, Record<number, string>>;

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
  for (const [key, time] of Object.entries(days)) {
    if (Number(key) % 7 === dow) return formatClockTime(time);
  }
  return null;
}

export function formatSummaryDate(value: string | Date | null | undefined): string | null {
  const ymd = ymdFromEventDate(value);
  return ymd ? `${MONTHS[ymd.m - 1]} ${ymd.d}, ${ymd.y}` : null;
}

export function buildBackblastSummaryLine(parts: {
  paxCount: number | null;
  qName: string | null;
  eventDate: string | Date | null;
  time: string | null;
}): string {
  return [
    parts.paxCount != null ? `${parts.paxCount} PAX` : null,
    parts.qName ? `Q ${parts.qName}` : null,
    formatSummaryDate(parts.eventDate),
    parts.time,
  ]
    .filter(Boolean)
    .join(" · ");
}
