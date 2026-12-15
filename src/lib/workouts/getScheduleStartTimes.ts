import { unstable_cache } from "next/cache";
import { getSql } from "@/lib/db";
import type { ScheduleStartTimes } from "@/lib/backblast/backblastSummaryLine";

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
    const rows = await sql`SELECT ao_name, day_of_week, start_time::text AS start_time FROM workout_schedule WHERE start_time IS NOT NULL ORDER BY start_time DESC`;
    const out: ScheduleStartTimes = {};
    for (const r of rows as Array<{ ao_name: string | null; day_of_week: number; start_time: string }>) {
      if (!r.ao_name) continue;
      // Ordered latest-first, so the earliest start overwrites last.
      (out[r.ao_name] ??= {})[r.day_of_week] = r.start_time;
    }
    return out;
  },
  ["workout-schedule-start-times-v1"],
  { revalidate: SCHEDULE_START_TIMES_CACHE_SECONDS, tags: ["workout-schedule"] },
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
