import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { impactRanges } from "../src/lib/stats/getImpactStats";

const src = readFileSync("src/lib/stats/getImpactStats.ts", "utf8");

test("home impact numbers come from the same source as the stats pages", () => {
  // f3_event_attendees is not populated; PAX are parsed from the backblast
  // text. Counting from that table showed 13 "unique HIM" while /stats showed
  // 27 for one month.
  assert.doesNotMatch(src, /f3_event_attendees/);
  assert.match(src, /getOverviewStats\(/);
});

test("active AOs counts the home region only, one per AO", () => {
  // The old count took every region's schedule: 16 "active AOs" for a region with 3.
  assert.match(src, /is_primary/);
  assert.match(src, /COUNT\(DISTINCT w\.ao_name\)/);
});

test("the numbers are cached for a day, not recomputed on every home render", () => {
  assert.match(src, /unstable_cache\(/);
});

test("ranges: all time starts before the first workout, this year starts on January 1", () => {
  const { allTime, thisYear } = impactRanges(new Date("2026-12-25T15:00:00Z"));
  assert.equal(allTime.from.toISOString().slice(0, 10), "2024-01-01");
  assert.equal(allTime.to.toISOString().slice(0, 10), "2026-12-25");
  assert.equal(thisYear.from.toISOString().slice(0, 10), "2026-01-01");
  assert.equal(thisYear.to.toISOString().slice(0, 10), "2026-12-25");
});

test("an empty result is treated as a failure, so zeros are never cached for a day", () => {
  assert.match(src, /totalPosts === 0\) throw/);
});
