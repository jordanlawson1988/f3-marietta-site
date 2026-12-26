/**
 * How the schedule reads on screen: day code, start time, the card for each
 * AO and the "start at" line. One place, because the AO card, the TopBar
 * next-workout link and the two "Find Your Beatdown" kickers all have to
 * agree: the link lands on a card, and the kicker promises times the cards
 * then show.
 *
 * Pure functions only: this is imported by client components.
 */

// ISO weekday (1 = Monday … 7 = Sunday), as stored in workout_schedule.
const DAY_CODES: Record<number, string> = {
  1: "MON",
  2: "TUE",
  3: "WED",
  4: "THU",
  5: "FRI",
  6: "SAT",
  7: "SUN",
};

const DAY_NAMES: Record<number, string> = {
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
  7: "Sunday",
};

/** 6 -> "Saturday". */
export function dayName(dayOfWeek: number): string {
  return DAY_NAMES[dayOfWeek] ?? "Monday";
}

/** 4 -> "THU". */
export function dayCode(dayOfWeek: number): string {
  return DAY_CODES[dayOfWeek] ?? "MON";
}

/** "06:00:00" -> "6:00am". */
export function formatStartTime(hhmmss: string): string {
  const [h, m] = hhmmss.split(":").map(Number);
  const hour12 = ((h + 11) % 12) + 1;
  const ampm = h < 12 ? "am" : "pm";
  return `${hour12}:${(m ?? 0).toString().padStart(2, "0")}${ampm}`;
}

/** "Marietta Square" -> "marietta-square". */
export function slugifyAo(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Key for one AO on one day: "ao-the-battlefield-thu". The search index
 * keeps a document per schedule row and names it with this. It is not a DOM
 * id: a card is per AO, see aoCardId.
 */
export function aoAnchorId(aoName: string, dayOfWeek: number): string {
  return `ao-${slugifyAo(aoName)}-${dayCode(dayOfWeek).toLowerCase()}`;
}

/** DOM id of an AO's card on /workouts and the home page: "ao-the-battlefield". */
export function aoCardId(aoName: string): string {
  return `ao-${slugifyAo(aoName)}`;
}

export type AoSession = { day_of_week: number; start_time: string; workout_type: string };

type GroupRow = AoSession & { ao_name: string; region_slug: string; address: string };

export type AoGroup<T> = {
  /** DOM id of the card, unique among the groups returned together. */
  id: string;
  /** The AO's first row of the week: its name, place, address and region. */
  first: T;
  /** Every day it meets, Monday first. */
  sessions: AoSession[];
};

const bySession = (a: AoSession, b: AoSession) =>
  a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time);

/**
 * One group per AO, in the order of the week. An AO that meets twice a week
 * used to be two cards with the same name and address.
 *
 * Rows join only when region, AO name and address all match, so an AO that
 * meets at two places stays two cards. Card ids stay unique either way: a
 * second card for the same AO name gets "-2". Pass the ids of cards already
 * on the page as `taken` when a second list shares it.
 */
export function groupWorkoutsByAo<T extends GroupRow>(rows: T[], taken: Iterable<string> = []): AoGroup<T>[] {
  const groups = new Map<string, { first: T; sessions: AoSession[] }>();
  for (const row of [...rows].sort(bySession)) {
    const key = `${row.region_slug}|${slugifyAo(row.ao_name)}|${row.address.trim().toLowerCase()}`;
    const session = { day_of_week: row.day_of_week, start_time: row.start_time, workout_type: row.workout_type };
    const group = groups.get(key);
    if (group) group.sessions.push(session);
    else groups.set(key, { first: row, sessions: [session] });
  }

  const used = new Set(taken);
  return Array.from(groups.values()).map((group) => {
    const base = aoCardId(group.first.ao_name);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return { id, first: group.first, sessions: group.sessions };
  });
}

/**
 * The lines a card prints for when an AO meets. Days that share a start time
 * and a workout type go on one line: "TUE, THU" at "5:30am".
 */
export function sessionLines(sessions: AoSession[]): Array<{ days: string; time: string; type: string }> {
  const lines: Array<{ days: string[]; start: string; type: string }> = [];
  for (const s of [...sessions].sort(bySession)) {
    const line = lines.find((l) => l.start === s.start_time && l.type === s.workout_type);
    if (line) line.days.push(dayCode(s.day_of_week));
    else lines.push({ days: [dayCode(s.day_of_week)], start: s.start_time, type: s.workout_type });
  }
  return lines.map((l) => ({ days: l.days.join(", "), time: formatStartTime(l.start), type: l.type }));
}

/** A single time as-is, several as a sorted "min–max" range so the copy
 *  doesn't hide the spread. */
function timeRange(times: string[]): string {
  const unique = Array.from(new Set(times)).sort();
  if (unique.length === 0) return "";
  if (unique.length === 1) return formatStartTime(unique[0]);
  return `${formatStartTime(unique[0])}–${formatStartTime(unique[unique.length - 1])}`;
}

type KickerRow = { region_slug: string; day_of_week: number; start_time: string };

/**
 * "Weekdays start at 5:30am, Saturdays at 6:00am. " from the Marietta
 * region's rows, trailing space included so the caller can append its own
 * copy. Empty when there is nothing to say. Built from the schedule because
 * hardcoded times have drifted from it twice.
 */
export function scheduleKickerIntro(workouts: KickerRow[]): string {
  const marietta = workouts.filter((w) => w.region_slug === "marietta");
  const weekdayTimes = marietta
    .filter((w) => w.day_of_week >= 1 && w.day_of_week <= 5)
    .map((w) => w.start_time);
  const satTimes = marietta
    .filter((w) => w.day_of_week === 6)
    .map((w) => w.start_time);

  const parts: string[] = [];
  if (weekdayTimes.length > 0) {
    parts.push(`Weekdays start at ${timeRange(weekdayTimes)}`);
  }
  if (satTimes.length > 0) {
    parts.push(`Saturdays at ${timeRange(satTimes)}`);
  }
  return parts.length > 0 ? `${parts.join(", ")}. ` : "";
}
