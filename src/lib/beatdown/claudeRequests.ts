import {
  ClaudeStopError,
  EPHEMERAL_CACHE,
  buildClaudeRequest,
  classifyClaudeError,
  type ClaudeRequest,
} from '@/lib/claude';
import { CLAUDE_TASKS } from '@/lib/constants/aiModels';
import { BEATDOWN_DRAFT_SCHEMA, BEATDOWN_SECTION_SCHEMAS } from '@/lib/beatdown/schema';
import { BEATDOWN_SYSTEM_INSTRUCTION } from '@/lib/beatdown/prompts/system';
import type { RegeneratePromptParts } from '@/lib/beatdown/prompts/regenerate';
import { DraftParseError, UnusableDraftError } from '@/lib/beatdown/draftGuard';
import type { FallbackReason } from '@/types/beatdown';

/**
 * Time budgets per builder route, all measured from the start of the request.
 * - `maxDurationS`: the route's `export const maxDuration` (a literal in the
 *   route file; a unit test checks the two agree).
 * - `routeBudgetMs`: when the model call's deadline falls. What is left of
 *   maxDuration after it is kept for serving the template draft (generate) or
 *   the honest 503 (regenerate), so a slow model never takes the function down.
 * - `minCallMs`: database work (input validation, buildBeatdownContext) runs
 *   before the call and outside its deadline; with less than this left of
 *   routeBudgetMs the call is skipped and the route takes its busy path.
 *
 * Measured at medium effort: generate 13-18s for 30-45 minute beatdowns and
 * 36-38s for 90 minutes (the form allows longer); regenerate about 6-7s.
 */
export const BEATDOWN_BUDGETS = {
  generate: { maxDurationS: 120, routeBudgetMs: 100_000, minCallMs: 20_000 },
  regenerate: { maxDurationS: 60, routeBudgetMs: 50_000, minCallMs: 8_000 },
} as const;

export type BeatdownRoute = keyof typeof BEATDOWN_BUDGETS;
/** One retry for a fast failure (429/529/connection). The deadline still bounds it. */
export const BEATDOWN_MAX_RETRIES = 1;

/**
 * Output budget, thinking included (thinking counts toward max_tokens even
 * though its text is not returned). Beatdowns of 75+ minutes carry more items.
 */
const LONG_BEATDOWN_MIN = 75;
const GENERATE_MAX_TOKENS = 12_000;
const GENERATE_LONG_MAX_TOKENS = 16_000;
const REGENERATE_MAX_TOKENS = 6_000;

/**
 * Deadline for the route's model call: what is left of its routeBudgetMs since
 * the request started, or null when that is under its minCallMs and the call
 * should be skipped.
 */
export function beatdownDeadlineMs(
  route: BeatdownRoute,
  startedAt: number,
  now: number = Date.now()
): number | null {
  const { routeBudgetMs, minCallMs } = BEATDOWN_BUDGETS[route];
  const left = routeBudgetMs - (now - startedAt);
  return left >= minCallMs ? left : null;
}

/** The system prompt is identical on every builder call: cache it. */
const SYSTEM = [{ type: 'text' as const, text: BEATDOWN_SYSTEM_INSTRUCTION, cache_control: EPHEMERAL_CACHE }];

export function buildGenerateRequest(userPrompt: string, lengthMin: number): ClaudeRequest {
  return buildClaudeRequest(CLAUDE_TASKS.beatdownGenerate, {
    system: SYSTEM,
    user: userPrompt,
    maxTokens: lengthMin >= LONG_BEATDOWN_MIN ? GENERATE_LONG_MAX_TOKENS : GENERATE_MAX_TOKENS,
    schema: BEATDOWN_DRAFT_SCHEMA,
  });
}

/**
 * The base prompt (pinned context, usage, Q inputs) is the same on every
 * regenerate of a draft, so it is cached; the current-draft tail varies and
 * goes last, uncached.
 */
export function buildRegenerateRequest(
  prompt: RegeneratePromptParts,
  section: 'warmup' | 'thang' | 'cot'
): ClaudeRequest {
  return buildClaudeRequest(CLAUDE_TASKS.beatdownRegenerate, {
    system: SYSTEM,
    user: [
      { type: 'text', text: prompt.base, cache_control: EPHEMERAL_CACHE },
      { type: 'text', text: prompt.tail },
    ],
    maxTokens: REGENERATE_MAX_TOKENS,
    schema: BEATDOWN_SECTION_SCHEMAS[section],
  });
}

/**
 * Which template fallback a failed generate earns, or null for a bug (an
 * error that never reached the API and is not about the reply).
 * - busy: no usable draft this time (refusal, max_tokens, unparseable or
 *   placeholder reply) or a transient API failure; a retry may succeed.
 * - unavailable: every other API error and a missing key; the owner must act.
 */
export function generateFallbackReason(err: unknown): FallbackReason | null {
  if (err instanceof ClaudeStopError || err instanceof DraftParseError || err instanceof UnusableDraftError) {
    return 'ai_model_busy';
  }
  return classifyClaudeError(err);
}

/**
 * How a failed section regenerate is answered.
 * - `unavailable`: the honest 503 (refusal, max_tokens, an unparseable reply,
 *   or any non-busy API error, the missing key included)
 * - `busy`: serve the template section (transient API failure, or a reply
 *   whose content is placeholder)
 * - `error`: a bug, 500
 */
export function regenerateFailure(err: unknown): 'unavailable' | 'busy' | 'error' {
  if (err instanceof ClaudeStopError || err instanceof DraftParseError) return 'unavailable';
  if (err instanceof UnusableDraftError) return 'busy';
  const reason = classifyClaudeError(err);
  if (reason === 'ai_model_unavailable') return 'unavailable';
  if (reason === 'ai_model_busy') return 'busy';
  return 'error';
}
