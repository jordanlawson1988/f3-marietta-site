import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  AI_FEATURES,
  AI_FEATURE_LABELS,
  AI_OUTCOMES,
  AI_OUTCOME_LABELS,
  CLAUDE_PRICES_PER_MTOK,
  DEFAULT_PUBLIC_AI_DAILY_BUDGET_USD,
  MAX_LOGGED_QUESTION_CHARS,
  PUBLIC_AI_FEATURES,
} from "../src/lib/constants/aiUsage";
import { CLAUDE_HAIKU_MODEL, CLAUDE_OPUS_MODEL, CLAUDE_SONNET_MODEL, CLAUDE_TASKS } from "../src/lib/constants/aiModels";
import {
  aiEventRow,
  estimateCostUsd,
  isPublicAiPaused,
  publicAiDailyBudgetUsd,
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

// --- the daily budget ----------------------------------------------------

test("budget: default, override, and bad values", () => {
  assert.equal(publicAiDailyBudgetUsd({}), DEFAULT_PUBLIC_AI_DAILY_BUDGET_USD);
  assert.equal(publicAiDailyBudgetUsd({ AI_PUBLIC_DAILY_BUDGET_USD: "12.5" }), 12.5);
  assert.equal(publicAiDailyBudgetUsd({ AI_PUBLIC_DAILY_BUDGET_USD: "0" }), 0);
  assert.equal(publicAiDailyBudgetUsd({ AI_PUBLIC_DAILY_BUDGET_USD: "lots" }), DEFAULT_PUBLIC_AI_DAILY_BUDGET_USD);
  assert.equal(publicAiDailyBudgetUsd({ AI_PUBLIC_DAILY_BUDGET_USD: "-3" }), DEFAULT_PUBLIC_AI_DAILY_BUDGET_USD);
  assert.equal(publicAiDailyBudgetUsd({ AI_PUBLIC_DAILY_BUDGET_USD: "" }), DEFAULT_PUBLIC_AI_DAILY_BUDGET_USD);
});

test("budget: paused at or over the budget, open under it", async () => {
  assert.equal(await isPublicAiPaused({ loadSpend: async () => 4.99, budgetUsd: 5 }), false);
  assert.equal(await isPublicAiPaused({ loadSpend: async () => 5, budgetUsd: 5 }), true);
  assert.equal(await isPublicAiPaused({ loadSpend: async () => 80, budgetUsd: 5 }), true);
});

test("budget: a budget of zero pauses the public features outright", async () => {
  assert.equal(await isPublicAiPaused({ loadSpend: async () => 0, budgetUsd: 0 }), true);
});

test("budget: if the spend cannot be read the features stay open", async () => {
  const paused = await isPublicAiPaused({
    loadSpend: async () => {
      throw new Error("database asleep");
    },
    budgetUsd: 5,
  });
  assert.equal(paused, false);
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
