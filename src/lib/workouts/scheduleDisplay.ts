/**
 * How a schedule row reads on screen: day code, start time, card anchor and
 * the "kick off at" line. One place, because the AO card, the TopBar muster
 * link and the two "Find Your Beatdown" kickers all have to agree — the link
 * lands on a card, and the kicker promises times the cards then show.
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
 * DOM id of the card for one AO on one day: "ao-the-battlefield-thu".
 * The day is part of it because /workouts renders a card per schedule row,
 * so an AO that meets twice a week has two cards.
 */
export function aoAnchorId(aoName: string, dayOfWeek: number): string {
  return `ao-${slugifyAo(aoName)}-${dayCode(dayOfWeek).toLowerCase()}`;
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
 * "Weekdays kick off at 5:30am, Saturdays at 5:30am. " from the Marietta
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
    parts.push(`Weekdays kick off at ${timeRange(weekdayTimes)}`);
  }
  if (satTimes.length > 0) {
    parts.push(`Saturdays at ${timeRange(satTimes)}`);
  }
  return parts.length > 0 ? `${parts.join(", ")}. ` : "";
}
