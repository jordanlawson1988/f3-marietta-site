import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  AI_FEATURES,
  AI_FEATURE_LABELS,
  AI_OUTCOMES,
  AI_OUTCOME_LABELS,
  CLAUDE_PRICES_PER_MTOK,
  AI_DAILY_SHARE_OF_MONTHLY_BUDGET,
  DEFAULT_AI_MONTHLY_BUDGET_USD,
  MAX_LOGGED_QUESTION_CHARS,
  PUBLIC_AI_FEATURES,
} from "../src/lib/constants/aiUsage";
import { CLAUDE_HAIKU_MODEL, CLAUDE_OPUS_MODEL, CLAUDE_SONNET_MODEL, CLAUDE_TASKS } from "../src/lib/constants/aiModels";
import {
  aiEventRow,
  estimateCostUsd,
  aiDailyBudgetUsd,
  aiMonthlyBudgetUsd,
  budgetStop,
  isAiMonthSpent,
  isPublicAiPaused,
  loadAiSpend,
  recordAiEvent,
} from "../src/lib/ai/usageLog";

// --- vocabulary ----------------------------------------------------------

test("every feature and outcome has a label", () => {
  for (const f of AI_FEATURES) assert.ok(AI_FEATURE_LABELS[f], f);
  for (const o of AI_OUTCOMES) assert.ok(AI_OUTCOME_LABELS[o], o);
  assert.deepEqual(Object.keys(AI_FEATURE_LABELS).sort(), [...AI_FEATURES].sort());
  assert.deepEqual(Object.keys(AI_OUTCOME_LABELS).sort(), [...AI_OUTCOMES].sort());
});

test("public features are a subset of the features, and the jobs are not public", () => {
  for (const f of PUBLIC_AI_FEATURES) assert.ok((AI_FEATURES as readonly string[]).includes(f));
  for (const job of ["knowledge_rebuild", "caption", "newsletter"]) {
    assert.ok(!(PUBLIC_AI_FEATURES as readonly string[]).includes(job), job);
  }
});

test("every model the app calls has a price", () => {
  for (const [name, task] of Object.entries(CLAUDE_TASKS)) {
    assert.ok(CLAUDE_PRICES_PER_MTOK[task.model], `${name} (${task.model}) has no price`);
  }
});

// --- cost ----------------------------------------------------------------

test("cost: input, cache write, cache read and output each at their own price", () => {
  const usage = { input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, output_tokens: 1_000_000 };
  assert.equal(estimateCostUsd(CLAUDE_SONNET_MODEL, usage), 2 + 2.5 + 0.1 + 10);
  assert.equal(estimateCostUsd(CLAUDE_OPUS_MODEL, usage), 4 + 5 + 0.2 + 20);
  assert.equal(estimateCostUsd(CLAUDE_HAIKU_MODEL, usage), 0.1 + 0.125 + 0.01 + 0.5);
});

test("cost: a typical search answer is about a cent", () => {
  const cost = estimateCostUsd(CLAUDE_SONNET_MODEL, { input_tokens: 900, cache_read_input_tokens: 6_300, output_tokens: 350 });
  assert.ok(cost > 0.004 && cost < 0.02, String(cost));
});

test("cost: missing counts are zero, and an unknown model is priced as the dearest", () => {
  assert.equal(estimateCostUsd(CLAUDE_SONNET_MODEL, {}), 0);
  assert.equal(estimateCostUsd(CLAUDE_SONNET_MODEL, null), 0);
  assert.equal(
    estimateCostUsd("some-future-model", { output_tokens: 1_000_000 }),
    Math.max(...Object.values(CLAUDE_PRICES_PER_MTOK).map((p) => p.output)),
  );
});

// --- the row -------------------------------------------------------------

test("row: computes the cost and keeps the token counts", () => {
  const row = aiEventRow({
    feature: "site_search",
    outcome: "knowledge",
    model: CLAUDE_SONNET_MODEL,
    durationMs: 1830.6,
    usage: { input_tokens: 900, cache_read_input_tokens: 6_300, cache_creation_input_tokens: 0, output_tokens: 350 },
    question: "  Is there a workout on Saturday?  ",
    details: { sources: ["workout:ao-germantown-sat"] },
  });
  assert.equal(row.feature, "site_search");
  assert.equal(row.outcome, "knowledge");
  assert.equal(row.duration_ms, 1831);
  assert.equal(row.input_tokens, 900);
  assert.equal(row.cache_read_tokens, 6_300);
  assert.equal(row.output_tokens, 350);
  assert.equal(row.question, "Is there a workout on Saturday?");
  assert.ok(row.cost_usd > 0);
  assert.equal(row.details, JSON.stringify({ sources: ["workout:ao-germantown-sat"] }));
});

test("row: a question is cut to the stored length, and no model means no cost", () => {
  const row = aiEventRow({ feature: "site_search", outcome: "direct", question: "x".repeat(500) });
  assert.equal(row.question?.length, MAX_LOGGED_QUESTION_CHARS);
  assert.equal(row.model, null);
  assert.equal(row.cost_usd, 0);
  assert.equal(row.details, "{}");
});

test("row: a blank question is stored as null", () => {
  assert.equal(aiEventRow({ feature: "assistant", outcome: "ok", question: "   " }).question, null);
  assert.equal(aiEventRow({ feature: "beatdown_generate", outcome: "ok" }).question, null);
});

// --- recording never breaks the request ----------------------------------

test("record: inserts one row", async () => {
  const calls: unknown[][] = [];
  const sql = (async (_strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push(values);
    return [];
  }) as never;
  await recordAiEvent({ feature: "assistant", outcome: "ok", model: CLAUDE_HAIKU_MODEL, question: "What is an FNG?" }, sql);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes("assistant"));
  assert.ok(calls[0].includes("What is an FNG?"));
});

test("record: a database failure is swallowed", async () => {
  const sql = (async () => {
    throw new Error('relation "ai_events" does not exist');
  }) as never;
  await assert.doesNotReject(recordAiEvent({ feature: "assistant", outcome: "ok" }, sql));
});

// --- the budget ----------------------------------------------------------
// The Anthropic account stops at $5 a calendar month (Jordan, 2026-12-25).
// The site keeps its own count so it degrades on purpose, not by API errors.

test("budget: $5 a month unless overridden; bad values fall back", () => {
  assert.equal(DEFAULT_AI_MONTHLY_BUDGET_USD, 5);
  assert.equal(aiMonthlyBudgetUsd({}), 5);
  assert.equal(aiMonthlyBudgetUsd({ AI_MONTHLY_BUDGET_USD: "12.5" }), 12.5);
  assert.equal(aiMonthlyBudgetUsd({ AI_MONTHLY_BUDGET_USD: "0" }), 0);
  assert.equal(aiMonthlyBudgetUsd({ AI_MONTHLY_BUDGET_USD: "lots" }), 5);
  assert.equal(aiMonthlyBudgetUsd({ AI_MONTHLY_BUDGET_USD: "-3" }), 5);
  assert.equal(aiMonthlyBudgetUsd({ AI_MONTHLY_BUDGET_USD: "" }), 5);
});

test("budget: the old daily setting no longer raises the limit", () => {
  assert.equal(aiMonthlyBudgetUsd({ AI_PUBLIC_DAILY_BUDGET_USD: "5" }), 5);
  assert.doesNotMatch(readFileSync("src/lib/ai/usageLog.ts", "utf8"), /AI_PUBLIC_DAILY_BUDGET_USD/);
});

test("budget: one day may use a fifth of the month", () => {
  assert.equal(AI_DAILY_SHARE_OF_MONTHLY_BUDGET, 0.2);
  assert.equal(aiDailyBudgetUsd(5), 1);
  assert.equal(aiDailyBudgetUsd(20), 4);
  assert.equal(aiDailyBudgetUsd(0), 0);
});

test("budget: open under both limits", () => {
  assert.equal(budgetStop({ monthUsd: 4.99, publicDayUsd: 0.99 }, 5), null);
  assert.equal(budgetStop({ monthUsd: 0, publicDayUsd: 0 }, 5), null);
});

test("budget: the month's total stops it, whatever today looks like", () => {
  assert.equal(budgetStop({ monthUsd: 5, publicDayUsd: 0 }, 5), "month");
  assert.equal(budgetStop({ monthUsd: 80, publicDayUsd: 3 }, 5), "month");
});

test("budget: a busy day stops it though the month has room", () => {
  assert.equal(budgetStop({ monthUsd: 1.2, publicDayUsd: 1 }, 5), "day");
  assert.equal(budgetStop({ monthUsd: 1.2, publicDayUsd: 0.99 }, 5), null);
});

test("budget: a budget of zero pauses the public features outright", async () => {
  assert.equal(budgetStop({ monthUsd: 0, publicDayUsd: 0 }, 0), "month");
  assert.equal(await isPublicAiPaused({ loadSpend: async () => ({ monthUsd: 0, publicDayUsd: 0 }), monthlyBudgetUsd: 0 }), true);
});

test("budget: the public features pause at either limit", async () => {
  const at = (monthUsd: number, publicDayUsd: number) =>
    isPublicAiPaused({ loadSpend: async () => ({ monthUsd, publicDayUsd }), monthlyBudgetUsd: 5 });
  assert.equal(await at(0.4, 0.3), false);
  assert.equal(await at(5, 0.3), true);
  assert.equal(await at(2, 1), true);
});

test("budget: scheduled jobs stop on the month only, not on a busy day", async () => {
  const at = (monthUsd: number, publicDayUsd: number) =>
    isAiMonthSpent({ loadSpend: async () => ({ monthUsd, publicDayUsd }), monthlyBudgetUsd: 5 });
  assert.equal(await at(2, 1.5), false);
  assert.equal(await at(5, 0), true);
});

test("budget: if the spend cannot be read everything stays open", async () => {
  const broken = {
    loadSpend: async () => {
      throw new Error("database asleep");
    },
    monthlyBudgetUsd: 5,
  };
  assert.equal(await isPublicAiPaused(broken), false);
  assert.equal(await isAiMonthSpent(broken), false);
});

test("budget: the month is every feature since the 1st (UTC); the day is the public features' last 24 hours", async () => {
  let text = "";
  let params: unknown[] = [];
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    text = strings.join("?");
    params = values;
    return [{ month_usd: "1.5", public_day_usd: "0.25" }];
  }) as never;
  assert.deepEqual(await loadAiSpend(sql), { monthUsd: 1.5, publicDayUsd: 0.25 });
  // The Anthropic limit resets at 00:00 UTC on the 1st; so does this.
  assert.match(text, /date_trunc\('month', now\(\) AT TIME ZONE 'UTC'\) AT TIME ZONE 'UTC'/);
  assert.match(text, /interval '24 hours'/);
  // Only the 24-hour figure is limited to the public features.
  assert.deepEqual(params, [[...PUBLIC_AI_FEATURES]]);
  assert.ok(text.indexOf("month_usd") < text.indexOf("feature = ANY"), "the month total must not be filtered by feature");
});

// --- every AI call site records and, when public, checks the budget -------

const PUBLIC_ROUTES = [
  "src/app/api/search/answer/route.ts",
  "src/app/api/assistant/route.ts",
  "src/app/api/beatdown/generate/route.ts",
  "src/app/api/beatdown/regenerate-section/route.ts",
];

for (const file of PUBLIC_ROUTES) {
  test(`${file} checks the budget before the model and records the call`, () => {
    const src = readFileSync(file, "utf8");
    assert.match(src, /isPublicAiPaused\(/);
    assert.match(src, /logAiEvent\(/);
    assert.ok(src.indexOf("isPublicAiPaused(") < src.indexOf("callClaude("), "budget check must come before the model call");
  });
}

for (const file of [
  "src/lib/beatdown/buildKnowledge.ts",
  "src/app/api/cron/generate-drafts/route.ts",
  "src/app/api/cron/generate-newsletter/route.ts",
]) {
  test(`${file} records its model calls`, () => {
    assert.match(readFileSync(file, "utf8"), /logAiEvent\(/);
  });
}

test("the nightly job prunes old usage rows", () => {
  assert.match(readFileSync("src/app/api/slack/reconcile/route.ts", "utf8"), /pruneAiEvents\(/);
});

test("the migration creates the table the log writes to", () => {
  const sql = readFileSync("supabase/migrations/20261225_ai_events.sql", "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS ai_events/);
  for (const column of ["feature", "outcome", "model", "duration_ms", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "cost_usd", "question", "details"]) {
    assert.match(sql, new RegExp(`\\b${column}\\b`), column);
  }
  assert.match(sql, /ADD COLUMN IF NOT EXISTS source_fingerprint/);
  assert.doesNotMatch(sql, /\bDROP\b/i);
});
