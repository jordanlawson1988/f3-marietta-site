import { getSql } from '@/lib/db';
import { AI_FEATURES, AI_FEATURE_LABELS, type AiFeature } from '@/lib/constants/aiUsage';
import { aiDailyBudgetUsd, aiMonthlyBudgetUsd, budgetStop, loadAiSpend, type AiSpend, type BudgetStop } from '@/lib/ai/usageLog';

/**
 * The admin view of the AI usage log, last 30 days: what each feature was
 * used for and cost, the questions the knowledge base did not cover, the most
 * recent questions, and who the builder drafted for.
 */

export const AI_REPORT_DAYS = 30;
const RECENT_QUESTIONS = 50;
const GAP_QUESTIONS = 40;

export interface AiUsageReport {
  days: number;
  budget: {
    /** Every feature, this calendar month (UTC). */
    monthSpentUsd: number;
    monthLimitUsd: number;
    /** The public features, last 24 hours. */
    daySpentUsd: number;
    dayLimitUsd: number;
    /** The limit that has the public features paused, if one does. */
    pausedBy: BudgetStop | null;
  };
  totalCostUsd: number;
  features: { feature: string; label: string; calls: number; costUsd: number; avgMs: number | null; notServed: number }[];
  /** Questions answered from general knowledge: the knowledge base had nothing. */
  gaps: { question: string; asked: number; lastAsked: string }[];
  recent: { at: string; feature: string; outcome: string; question: string }[];
  builder: { ao: string; drafts: number }[];
}

type Row = Record<string, unknown>;
export interface RawAiUsage {
  features: Row[];
  gaps: Row[];
  recent: Row[];
  builder: Row[];
}

const num = (value: unknown): number => Number(value ?? 0) || 0;
const iso = (value: unknown): string => (value instanceof Date ? value.toISOString() : String(value ?? ''));
const round = (value: number, places: number): number => Math.round(value * 10 ** places) / 10 ** places;

export function shapeAiUsageReport(raw: RawAiUsage, spend: AiSpend, monthlyBudgetUsd: number): AiUsageReport {
  const byFeature = new Map(raw.features.map((r) => [String(r.feature), r]));
  const featureRow = (feature: string) => {
    const r = byFeature.get(feature);
    return {
      feature,
      label: AI_FEATURE_LABELS[feature as AiFeature] ?? feature,
      calls: num(r?.calls),
      costUsd: round(num(r?.cost_usd), 4),
      avgMs: r?.avg_ms == null ? null : Math.round(num(r.avg_ms)),
      notServed: num(r?.not_served),
    };
  };
  const known = new Set<string>(AI_FEATURES);
  const features = [
    ...AI_FEATURES.map(featureRow),
    ...[...byFeature.keys()].filter((f) => !known.has(f)).map(featureRow),
  ];

  return {
    days: AI_REPORT_DAYS,
    budget: {
      monthSpentUsd: round(spend.monthUsd, 4),
      monthLimitUsd: monthlyBudgetUsd,
      daySpentUsd: round(spend.publicDayUsd, 4),
      dayLimitUsd: aiDailyBudgetUsd(monthlyBudgetUsd),
      pausedBy: budgetStop(spend, monthlyBudgetUsd),
    },
    totalCostUsd: round(features.reduce((sum, f) => sum + f.costUsd, 0), 4),
    features,
    gaps: raw.gaps.map((r) => ({ question: String(r.question ?? ''), asked: num(r.asked), lastAsked: iso(r.last_asked) })),
    recent: raw.recent.map((r) => ({
      at: iso(r.created_at),
      feature: String(r.feature ?? ''),
      outcome: String(r.outcome ?? ''),
      question: String(r.question ?? ''),
    })),
    builder: raw.builder.map((r) => ({ ao: r.ao ? String(r.ao) : 'No AO picked', drafts: num(r.drafts) })),
  };
}

export async function loadAiUsageReport(): Promise<AiUsageReport> {
  const sql = getSql();
  const [features, gaps, recent, builder, spend] = await Promise.all([
    sql`
      SELECT feature,
             COUNT(*)::int AS calls,
             COALESCE(SUM(cost_usd), 0)::float8 AS cost_usd,
             AVG(duration_ms)::float8 AS avg_ms,
             COUNT(*) FILTER (WHERE outcome IN ('failed', 'fallback'))::int AS not_served
      FROM ai_events
      WHERE created_at > now() - make_interval(days => ${AI_REPORT_DAYS})
      GROUP BY feature
    `,
    sql`
      SELECT MIN(question) AS question, COUNT(*)::int AS asked, MAX(created_at) AS last_asked
      FROM ai_events
      WHERE created_at > now() - make_interval(days => ${AI_REPORT_DAYS})
        AND feature = 'site_search' AND outcome = 'general' AND question IS NOT NULL
      GROUP BY lower(question)
      ORDER BY asked DESC, last_asked DESC
      LIMIT ${GAP_QUESTIONS}
    `,
    sql`
      SELECT created_at, feature, outcome, question
      FROM ai_events
      WHERE question IS NOT NULL
      ORDER BY created_at DESC
      LIMIT ${RECENT_QUESTIONS}
    `,
    sql`
      SELECT details->>'ao' AS ao, COUNT(*)::int AS drafts
      FROM ai_events
      WHERE created_at > now() - make_interval(days => ${AI_REPORT_DAYS})
        AND feature = 'beatdown_generate'
      GROUP BY 1
      ORDER BY drafts DESC
    `,
    loadAiSpend(sql),
  ]);
  return shapeAiUsageReport({ features, gaps, recent, builder } as RawAiUsage, spend, aiMonthlyBudgetUsd());
}
