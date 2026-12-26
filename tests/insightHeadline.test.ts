import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildInsightHeadline } from "../src/lib/stats/buildInsightHeadline";

// The one sentence at the top of /stats. It read "F3 Marietta posted 15
// backblasts, led by The Battlefield with 8 posts, drawing 27 unique PAX and
// 2 FNGs on the books": four insider words in one line.
type Stats = Parameters<typeof buildInsightHeadline>[0]["stats"];
const stats = (over: Partial<Stats>): Stats =>
  ({ totalPosts: 15, uniquePax: 27, newFngs: 2, byAo: [{ ao: "The Battlefield", aoSlug: "the-battlefield", count: 8 }], compare: null, ...over }) as Stats;

test("the stats summary reads in plain words", () => {
  assert.equal(
    buildInsightHeadline({ stats: stats({}), rangeLabel: "This month", scope: "region" }),
    "F3 Marietta held 15 workouts, the most at The Battlefield with 8. 27 men came, 2 for the first time.",
  );
});

test("one workout, one man and no first-timers still read right", () => {
  assert.equal(
    buildInsightHeadline({ stats: stats({ totalPosts: 1, uniquePax: 1, newFngs: 0, byAo: [] }), rangeLabel: "This week", scope: "region" }),
    "F3 Marietta held 1 workout. 1 man came.",
  );
});

test("a location's page names the location and skips the leader clause", () => {
  assert.equal(
    buildInsightHeadline({ stats: stats({ totalPosts: 8, uniquePax: 26, newFngs: 1 }), rangeLabel: "This month", scope: "ao", aoName: "Kenmo" }),
    "Kenmo held 8 workouts. 26 men came, 1 for the first time.",
  );
});

test("an empty period says so", () => {
  assert.equal(
    buildInsightHeadline({ stats: stats({ totalPosts: 0, uniquePax: 0, newFngs: 0, byAo: [] }), rangeLabel: "This month", scope: "region" }),
    "F3 Marietta has no workouts logged for this month.",
  );
});

test("a comparison is kept, in the same words as before", () => {
  const compare = { totalPosts: { prior: 10, label: "vs last mo" } } as Stats["compare"];
  assert.match(
    buildInsightHeadline({ stats: stats({ compare }), rangeLabel: "This month", scope: "region" }),
    /^F3 Marietta held 15 workouts \(up 50% vs last mo\), the most at/,
  );
});
