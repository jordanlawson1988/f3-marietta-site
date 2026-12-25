import { CLAUDE_HAIKU_MODEL, CLAUDE_OPUS_MODEL, CLAUDE_SONNET_MODEL } from '@/lib/constants/aiModels';

/**
 * The vocabulary of the AI usage log (`ai_events`), declared once: the routes
 * that write it, the budget check and the admin page that reads it all import
 * from here. Client-safe.
 */

/** Where a model call came from. */
export const AI_FEATURES = [
  'site_search',
  'assistant',
  'beatdown_generate',
  'beatdown_regenerate',
  'knowledge_rebuild',
  'caption',
  'newsletter',
] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export const AI_FEATURE_LABELS: Record<AiFeature, string> = {
  site_search: 'Home search',
  assistant: 'AMA widget',
  beatdown_generate: 'Beatdown Builder',
  beatdown_regenerate: 'Builder: redo a section',
  knowledge_rebuild: 'Weekly knowledge rebuild',
  caption: 'Instagram captions',
  newsletter: 'Newsletter',
};

/**
 * Features anyone on the internet can trigger. These stop calling the model
 * at either budget limit (the month, or one day's share of it). Scheduled
 * jobs stop on the month only.
 */
export const PUBLIC_AI_FEATURES = [
  'site_search',
  'assistant',
  'beatdown_generate',
  'beatdown_regenerate',
] as const satisfies readonly AiFeature[];

/**
 * How a request ended.
 * - `knowledge` / `general` / `off_topic`: a search answer, by what it rested on
 *   (`general` is the one to read: the knowledge base did not cover the question)
 * - `direct`: answered straight from the glossary or FAQ, no model call
 * - `ok`: the model produced the result (widget answer, draft, rebuild)
 * - `fallback`: the model failed and a template or canned reply was served
 * - `failed`: nothing usable was served
 * - `paused`: skipped because the AI budget was spent
 */
export const AI_OUTCOMES = ['knowledge', 'general', 'off_topic', 'direct', 'ok', 'fallback', 'failed', 'paused'] as const;
export type AiOutcome = (typeof AI_OUTCOMES)[number];

export const AI_OUTCOME_LABELS: Record<AiOutcome, string> = {
  knowledge: 'From the knowledge base',
  general: 'General F3 guidance',
  off_topic: 'Off topic',
  direct: 'Glossary or FAQ, no AI',
  ok: 'AI answered',
  fallback: 'Template served',
  failed: 'Failed',
  paused: 'Paused: budget',
};

/** A stored question is cut to this many characters. No name or address is stored with it. */
export const MAX_LOGGED_QUESTION_CHARS = 200;

/** Usage rows older than this are deleted by the nightly job. */
export const AI_EVENT_RETENTION_DAYS = 180;

/**
 * What the site may spend on Claude in one calendar month, every feature
 * counted. It matches the monthly spend limit on the Anthropic account
 * ($5, Jordan, 2026-12-25) and runs on the same clock: the month starts at
 * 00:00 UTC on the 1st. Override with AI_MONTHLY_BUDGET_USD (0 pauses the
 * public features). If the account limit changes, change this with it.
 *
 * Past the account limit the API refuses every call until the 1st. Counting
 * here lets the site step down on purpose (knowledge-base answers, template
 * drafts) instead of finding out one failed request at a time.
 */
export const DEFAULT_AI_MONTHLY_BUDGET_USD = 5;

/**
 * The share of the monthly budget the public features may spend in any 24
 * hours, so one busy day or one flood of requests cannot use up the month.
 * At $5 a month that is $1 a day: about ten builder drafts.
 */
export const AI_DAILY_SHARE_OF_MONTHLY_BUDGET = 0.2;

/** One greppable tag for every request the budget stopped. */
export const AI_BUDGET_PAUSED_LOG_TAG = 'AI_BUDGET_PAUSED';

export interface ClaudePrice {
  /** USD per million tokens. */
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

/**
 * List prices, USD per million tokens, with 5-minute cache writes
 * (platform.claude.com/docs/en/about-claude/pricing, read 2026-12-25). An
 * estimate for the usage log and the budget, not the invoice.
 */
export const CLAUDE_PRICES_PER_MTOK: Record<string, ClaudePrice> = {
  [CLAUDE_OPUS_MODEL]: { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
  [CLAUDE_SONNET_MODEL]: { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
  // Prompts up to 100,000 tokens, which every call here is.
  [CLAUDE_HAIKU_MODEL]: { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5 },
};
