import { unstable_cache } from "next/cache";
import { getSql } from "@/lib/db";
import { getOverviewStats } from "./getOverviewStats";
import { parseTimeRange, type TimeRange } from "./timeRange";

export type ImpactStats = {
  uniqueHim: number;
  workoutsLed: number;
  activeAOs: number;
  fngsThisYear: number;
};

/** Before the first workout on record (The Battlefield, June 2024). */
const ARCHIVE_START = new Date(Date.UTC(2024, 0, 1));
const IMPACT_CACHE_SECONDS = 86_400;
export const IMPACT_STATS_TAG = "impact-stats";

export function impactRanges(now: Date = new Date()): { allTime: TimeRange; thisYear: TimeRange } {
  const thisYear = parseTimeRange({ range: "ytd" }, now)!;
  return {
    // Built by hand: a "custom" range from the URL is capped at two years.
    allTime: { slug: "custom", from: ARCHIVE_START, to: thisYear.to, label: "All time" },
    thisYear,
  };
}

/**
 * The four numbers on the home page's Impact band. PAX and FNG counts come
 * from getOverviewStats, the same parse of the backblast text the stats pages
 * use, so the home page and /stats cannot disagree. AOs are the home region's
 * only, one per AO however many days it meets.
 */
async function loadImpactStats(): Promise<ImpactStats> {
  const sql = getSql();
  const { allTime, thisYear } = impactRanges();
  const [all, year, aoRows] = await Promise.all([
    getOverviewStats(allTime, null, 1),
    getOverviewStats(thisYear, null, 1),
    sql`
      SELECT COUNT(DISTINCT w.ao_name)::int AS n
      FROM workout_schedule w
      JOIN regions r ON r.id = w.region_id
      WHERE w.is_active = true AND r.is_primary = true
    `,
  ]);
  // getOverviewStats answers a failed query with zeros instead of throwing.
  // An archive with no posts at all is that failure, and must not be cached
  // for a day as if it were the truth.
  if (all.totalPosts === 0) throw new Error("impact stats came back empty");
  return {
    uniqueHim: all.uniquePax,
    workoutsLed: all.totalPosts,
    activeAOs: Number(aoRows[0]?.n ?? 0),
    fngsThisYear: year.newFngs,
  };
}

// Several queries and a parse of every backblast: once a day is plenty for a
// band of round numbers. A thrown error is not cached.
const loadImpactStatsCached = unstable_cache(loadImpactStats, ["impact-stats-v2"], {
  revalidate: IMPACT_CACHE_SECONDS,
  tags: [IMPACT_STATS_TAG],
});

export async function getImpactStats(): Promise<ImpactStats> {
  try {
    return await loadImpactStatsCached();
  } catch (err) {
    console.error("[getImpactStats] failed:", err);
    return { uniqueHim: 0, workoutsLed: 0, activeAOs: 0, fngsThisYear: 0 };
  }
}
