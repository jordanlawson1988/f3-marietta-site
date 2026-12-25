import { unstable_cache } from 'next/cache';
import { after } from 'next/server';
import { getSql } from '@/lib/db';
import {
  AI_BUDGET_PAUSED_LOG_TAG,
  AI_EVENT_RETENTION_DAYS,
  CLAUDE_PRICES_PER_MTOK,
  AI_DAILY_SHARE_OF_MONTHLY_BUDGET,
  DEFAULT_AI_MONTHLY_BUDGET_USD,
  MAX_LOGGED_QUESTION_CHARS,
  PUBLIC_AI_FEATURES,
  type AiFeature,
  type AiOutcome,
  type ClaudePrice,
} from '@/lib/constants/aiUsage';

/**
 * The AI usage log: one row per AI request in `ai_events`. It answers three
 * things the site could not before: what people ask (and which questions the
 * knowledge base did not cover), whether anyone uses the builder, and what
 * the model calls cost. The same rows drive the monthly budget.
 *
 * Nothing here may break the request it describes: recording never throws,
 * and a budget that cannot be read leaves the features open.
 */

type Sql = ReturnType<typeof getSql>;

/** The token counts on a Messages API response. */
export interface TokenUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

export interface AiEvent {
  feature: AiFeature;
  outcome: AiOutcome;
  /** The model that served it; null when no model was called. */
  model?: string | null;
  durationMs?: number | null;
  usage?: TokenUsage | null;
  /** What the person typed (search and widget only). Stored without identity. */
  question?: string | null;
  /** Small, non-personal context: cited sources, AO, focus, failure reason. */
  details?: Record<string, unknown>;
}

const DEAREST: ClaudePrice = Object.values(CLAUDE_PRICES_PER_MTOK).reduce((a, b) => (b.output > a.output ? b : a));

/** Estimated cost of one call. An unknown model is priced as the dearest, so the budget errs low. */
export function estimateCostUsd(model: string, usage: TokenUsage | null | undefined): number {
  if (!usage) return 0;
  const price = CLAUDE_PRICES_PER_MTOK[model] ?? DEAREST;
  return (
    ((usage.input_tokens ?? 0) * price.input +
      (usage.cache_creation_input_tokens ?? 0) * price.cacheWrite +
      (usage.cache_read_input_tokens ?? 0) * price.cacheRead +
      (usage.output_tokens ?? 0) * price.output) /
    1_000_000
  );
}

export interface AiEventRow {
  feature: AiFeature;
  outcome: AiOutcome;
  model: string | null;
  duration_ms: number | null;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  cost_usd: number;
  question: string | null;
  /** JSON text for the jsonb column. */
  details: string;
}

export function aiEventRow(event: AiEvent): AiEventRow {
  const model = event.model ?? null;
  const question = event.question?.trim().slice(0, MAX_LOGGED_QUESTION_CHARS) || null;
  return {
    feature: event.feature,
    outcome: event.outcome,
    model,
    duration_ms: event.durationMs == null ? null : Math.round(event.durationMs),
    input_tokens: event.usage?.input_tokens ?? 0,
    output_tokens: event.usage?.output_tokens ?? 0,
    cache_read_tokens: event.usage?.cache_read_input_tokens ?? 0,
    cache_write_tokens: event.usage?.cache_creation_input_tokens ?? 0,
    cost_usd: model ? Math.round(estimateCostUsd(model, event.usage) * 1e6) / 1e6 : 0,
    question,
    details: JSON.stringify(event.details ?? {}),
  };
}

/** Write one usage row. Never throws: a failed insert is logged and dropped. */
export async function recordAiEvent(event: AiEvent, sql?: Sql): Promise<void> {
  try {
    const row = aiEventRow(event);
    const run = sql ?? getSql();
    await run`
      INSERT INTO ai_events (
        feature, outcome, model, duration_ms, input_tokens, output_tokens,
        cache_read_tokens, cache_write_tokens, cost_usd, question, details
      ) VALUES (
        ${row.feature}, ${row.outcome}, ${row.model}, ${row.duration_ms}, ${row.input_tokens}, ${row.output_tokens},
        ${row.cache_read_tokens}, ${row.cache_write_tokens}, ${row.cost_usd}, ${row.question}, ${row.details}::jsonb
      )
    `;
  } catch (err) {
    console.error('[ai-usage] could not record event:', err instanceof Error ? err.message : err);
  }
}

/**
 * Record after the response has been sent, so the person waiting never pays
 * for the insert. Outside a request (a script, a test) it runs at once.
 */
export function logAiEvent(event: AiEvent): void {
  try {
    after(() => recordAiEvent(event));
  } catch {
    void recordAiEvent(event);
  }
}

/** Delete usage rows past the retention window. Called by the nightly job. */
export async function pruneAiEvents(sql?: Sql): Promise<void> {
  try {
    const run = sql ?? getSql();
    await run`DELETE FROM ai_events WHERE created_at < now() - make_interval(days => ${AI_EVENT_RETENTION_DAYS})`;
  } catch (err) {
    console.error('[ai-usage] could not prune events:', err instanceof Error ? err.message : err);
  }
}

// ---------------------------------------------------------------------------
// The budget: a calendar month for everything, one day's share for the public
// ---------------------------------------------------------------------------

type Env = Record<string, string | undefined>;

/** AI_MONTHLY_BUDGET_USD when it is a number of zero or more, else the default. */
export function aiMonthlyBudgetUsd(env: Env = process.env): number {
  const raw = env.AI_MONTHLY_BUDGET_USD?.trim();
  if (!raw) return DEFAULT_AI_MONTHLY_BUDGET_USD;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_AI_MONTHLY_BUDGET_USD;
}

/** What the public features may spend in any 24 hours, in USD. */
export function aiDailyBudgetUsd(monthlyBudgetUsd: number): number {
  return Math.round(monthlyBudgetUsd * AI_DAILY_SHARE_OF_MONTHLY_BUDGET * 100) / 100;
}

/** Estimated spend, in USD. */
export interface AiSpend {
  /** Every feature, since 00:00 UTC on the 1st. */
  monthUsd: number;
  /** The public features, over the last 24 hours. */
  publicDayUsd: number;
}

/** How long one reading of the spend is reused. A flood overshoots by at most this much traffic. */
const SPEND_CACHE_SECONDS = 60;

export async function loadAiSpend(sql?: Sql): Promise<AiSpend> {
  const run = sql ?? getSql();
  const rows = (await run`
    WITH bounds AS (
      SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS month_start,
             now() - interval '24 hours' AS day_start
    )
    SELECT
      COALESCE(SUM(e.cost_usd) FILTER (WHERE e.created_at >= b.month_start), 0)::float8 AS month_usd,
      COALESCE(SUM(e.cost_usd) FILTER (
        WHERE e.created_at > b.day_start AND e.feature = ANY(${[...PUBLIC_AI_FEATURES]})
      ), 0)::float8 AS public_day_usd
    FROM bounds b
    LEFT JOIN ai_events e ON e.created_at >= LEAST(b.month_start, b.day_start)
  `) as { month_usd: number | string; public_day_usd: number | string }[];
  return {
    monthUsd: Number(rows[0]?.month_usd ?? 0),
    publicDayUsd: Number(rows[0]?.public_day_usd ?? 0),
  };
}

const loadAiSpendCached = unstable_cache(() => loadAiSpend(), ['ai-spend-month-and-day'], {
  revalidate: SPEND_CACHE_SECONDS,
});

/** Which limit has been reached: the month, one day's share of it, or neither. */
export type BudgetStop = 'month' | 'day';

export function budgetStop(spend: AiSpend, monthlyBudgetUsd: number): BudgetStop | null {
  if (monthlyBudgetUsd <= 0 || spend.monthUsd >= monthlyBudgetUsd) return 'month';
  if (spend.publicDayUsd >= aiDailyBudgetUsd(monthlyBudgetUsd)) return 'day';
  return null;
}

export interface BudgetCheck {
  loadSpend?: () => Promise<AiSpend>;
  monthlyBudgetUsd?: number;
}

/**
 * Reads the spend and names the limit reached, if any. Fails open: if the
 * spend cannot be read, nothing is stopped (the per-address rate limit and
 * the account's own spend limit still apply).
 */
async function currentBudgetStop(check: BudgetCheck): Promise<BudgetStop | null> {
  const budget = check.monthlyBudgetUsd ?? aiMonthlyBudgetUsd();
  if (budget <= 0) return 'month';
  try {
    return budgetStop(await (check.loadSpend ?? loadAiSpendCached)(), budget);
  } catch (err) {
    console.error('[ai-usage] could not read the AI spend:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** True when the public features should not call the model: either limit has been reached. */
export async function isPublicAiPaused(check: BudgetCheck = {}): Promise<boolean> {
  return (await currentBudgetStop(check)) !== null;
}

/**
 * True when the month's budget is spent. For scheduled jobs: a busy day for
 * the public features is no reason to skip the weekly knowledge rebuild.
 */
export async function isAiMonthSpent(check: BudgetCheck = {}): Promise<boolean> {
  return (await currentBudgetStop(check)) === 'month';
}

/** The one log line for a request the budget stopped. */
export function warnBudgetPaused(feature: AiFeature, requestId: string): void {
  console.warn(`[${feature}:${requestId}] ${AI_BUDGET_PAUSED_LOG_TAG}: AI budget reached, model call skipped`);
}
