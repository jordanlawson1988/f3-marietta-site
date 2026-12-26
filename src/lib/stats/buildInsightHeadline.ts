import type { OverviewWithCompare } from "./getOverviewStatsWithCompare";

type Args = {
  stats: OverviewWithCompare;
  rangeLabel: string;
  scope: "region" | "ao";
  aoName?: string;
};

/**
 * The page in one plain sentence or two, for the current filter. Never
 * empty, with or without compare data.
 */
export function buildInsightHeadline({
  stats,
  rangeLabel,
  scope,
  aoName,
}: Args): string {
  const who = scope === "ao" && aoName ? aoName : "F3 Marietta";
  const workouts = stats.totalPosts;
  const men = stats.uniquePax;
  const firstTimers = stats.newFngs;

  if (workouts === 0) {
    return `${who} has no workouts logged for ${rangeLabel.toLowerCase()}.`;
  }

  const c = stats.compare;
  let held = `${workouts.toLocaleString()} workout${workouts === 1 ? "" : "s"}`;
  if (c && c.totalPosts.prior !== null) {
    const prior = c.totalPosts.prior;
    if (prior === 0) {
      held = `${held} (new ${c.totalPosts.label})`;
    } else {
      const pct = Math.round(((workouts - prior) / prior) * 100);
      const direction = pct > 0 ? "up" : pct < 0 ? "down" : "flat";
      held = `${held} (${direction} ${Math.abs(pct)}% ${c.totalPosts.label})`;
    }
  }

  let most = "";
  if (scope === "region" && stats.byAo.length > 0) {
    const top = stats.byAo[0];
    most = `, the most at ${top.ao} with ${top.count}`;
  }

  const came = `${men.toLocaleString()} ${men === 1 ? "man" : "men"} came`;
  const firsts = firstTimers > 0 ? `, ${firstTimers} for the first time` : "";

  return `${who} held ${held}${most}. ${came}${firsts}.`;
}
