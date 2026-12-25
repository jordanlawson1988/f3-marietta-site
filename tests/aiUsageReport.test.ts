import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { AI_FEATURES } from "../src/lib/constants/aiUsage";
import { shapeAiUsageReport } from "../src/lib/ai/usageReport";

const RAW = {
  features: [
    { feature: "site_search", calls: "12", cost_usd: "0.104500", avg_ms: "1830.4", not_served: "1" },
    { feature: "beatdown_generate", calls: 3, cost_usd: 0.61, avg_ms: 27500, not_served: 0 },
    { feature: "something_new", calls: 1, cost_usd: 0, avg_ms: null, not_served: 0 },
  ],
  gaps: [{ question: "Do you have a 5k team?", asked: "3", last_asked: "2026-12-24T12:00:00.000Z" }],
  recent: [{ created_at: "2026-12-25T03:00:00.000Z", feature: "assistant", outcome: "ok", question: "What is an FNG?" }],
  builder: [{ ao: "The Battlefield", drafts: "2" }, { ao: null, drafts: "1" }],
};

test("every feature has a row, in a fixed order, even with no calls", () => {
  const report = shapeAiUsageReport(RAW, { monthUsd: 0, publicDayUsd: 0 }, 5);
  assert.deepEqual(report.features.slice(0, AI_FEATURES.length).map((f) => f.feature), [...AI_FEATURES]);
  const widget = report.features.find((f) => f.feature === "assistant")!;
  assert.deepEqual(widget, { feature: "assistant", label: "AMA widget", calls: 0, costUsd: 0, avgMs: null, notServed: 0 });
});

test("numbers arrive as numbers, whatever the driver returned", () => {
  const report = shapeAiUsageReport(RAW, { monthUsd: 0, publicDayUsd: 0 }, 5);
  const search = report.features.find((f) => f.feature === "site_search")!;
  assert.deepEqual(search, { feature: "site_search", label: "Home search", calls: 12, costUsd: 0.1045, avgMs: 1830, notServed: 1 });
  assert.equal(report.totalCostUsd, 0.7145);
  assert.deepEqual(report.gaps, [{ question: "Do you have a 5k team?", asked: 3, lastAsked: "2026-12-24T12:00:00.000Z" }]);
});

test("a feature the page does not know yet is still shown, by its raw name", () => {
  const report = shapeAiUsageReport(RAW, { monthUsd: 0, publicDayUsd: 0 }, 5);
  assert.equal(report.features.at(-1)?.label, "something_new");
});

test("builder use: by AO, with no-AO drafts labeled", () => {
  const report = shapeAiUsageReport(RAW, { monthUsd: 0, publicDayUsd: 0 }, 5);
  assert.deepEqual(report.builder, [{ ao: "The Battlefield", drafts: 2 }, { ao: "No AO picked", drafts: 1 }]);
});

test("budget: the month and the day, each against its limit, and what stopped it", () => {
  assert.deepEqual(shapeAiUsageReport(RAW, { monthUsd: 0.31234567, publicDayUsd: 0.2 }, 5).budget, {
    monthSpentUsd: 0.3123,
    monthLimitUsd: 5,
    daySpentUsd: 0.2,
    dayLimitUsd: 1,
    pausedBy: null,
  });
  assert.equal(shapeAiUsageReport(RAW, { monthUsd: 5.01, publicDayUsd: 0 }, 5).budget.pausedBy, "month");
  assert.equal(shapeAiUsageReport(RAW, { monthUsd: 2, publicDayUsd: 1.1 }, 5).budget.pausedBy, "day");
  assert.equal(shapeAiUsageReport(RAW, { monthUsd: 0, publicDayUsd: 0 }, 0).budget.pausedBy, "month");
});

test("the admin page states the monthly budget, not a daily one", () => {
  const page = readFileSync("src/app/admin/ai/page.tsx", "utf8");
  assert.match(page, /monthly budget/);
  assert.doesNotMatch(page, /daily budget/);
});

test("the report is admin-only and linked from the admin nav", () => {
  const route = readFileSync("src/app/api/admin/ai-usage/route.ts", "utf8");
  assert.ok(route.indexOf("requireAdmin(") > 0 && route.indexOf("requireAdmin(") < route.indexOf("loadAiUsageReport("));
  assert.match(readFileSync("src/app/admin/layout.tsx", "utf8"), /href: "\/admin\/ai"/);
});
