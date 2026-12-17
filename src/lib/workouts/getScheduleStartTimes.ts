import { unstable_cache } from "next/cache";
import { getSql } from "@/lib/db";
import { buildScheduleStartTimes, type ScheduleRow, type ScheduleStartTimes } from "@/lib/backblast/backblastSummaryLine";

/** Revalidated by the admin workout mutation routes. */
export const SCHEDULE_START_TIMES_TAG = "workout-schedule";

/** The schedule changes rarely and every card list shares it: one Neon wake a day. */
export const SCHEDULE_START_TIMES_CACHE_SECONDS = 86_400;

/**
 * Whole workout_schedule (inactive rows included, since old backblasts belong
 * to retired AOs) as AO name -> day of week -> earliest start time.
 * getWorkoutSchedule() is not reused: it is active-only, grouped by region and
 * has no Sunday slot.
 */
const queryScheduleStartTimes = unstable_cache(
  async (): Promise<ScheduleStartTimes> => {
    const sql = getSql();
    const rows = await sql`SELECT ao_name, day_of_week, start_time::text AS start_time, COALESCE(is_active, false) AS is_active FROM workout_schedule WHERE start_time IS NOT NULL`;
    return buildScheduleStartTimes(rows as ScheduleRow[]);
  },
  ["workout-schedule-start-times-v1"],
  { revalidate: SCHEDULE_START_TIMES_CACHE_SECONDS, tags: [SCHEDULE_START_TIMES_TAG] },
);

/** Empty on any failure (the cache does not store a thrown result), so cards simply omit the time. */
export async function getScheduleStartTimes(): Promise<ScheduleStartTimes> {
  try {
    return await queryScheduleStartTimes();
  } catch (error) {
    console.error("[getScheduleStartTimes] failed:", error);
    return {};
  }
}
