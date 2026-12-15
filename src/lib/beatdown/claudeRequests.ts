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
import type { FallbackReason } from '@/types/beatdown';

/**
 * Time the generate and regenerate routes give the model call, measured from
 * the start of the request. Both routes run with maxDuration = 60; the last
 * 10s are kept for serving the template draft (or the honest 503) after a
 * missed deadline, so a slow model can never take the function down with it.
 */
export const BEATDOWN_ROUTE_BUDGET_MS = 50_000;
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
 * Which template fallback a failed generate earns, or null for a real error.
 * A refusal or a max_tokens cut-off produced no usable draft this time; the
 * public notice is the same either way and a retry may succeed, so it is
 * reported as busy.
 */
export function generateFallbackReason(err: unknown): FallbackReason | null {
  if (err instanceof ClaudeStopError) return 'ai_model_busy';
  return classifyClaudeError(err);
}

/**
 * How a failed section regenerate is answered.
 * - `unavailable`: the honest 503 (a single section cannot be rebuilt honestly
 *   from a template when the model refused, ran out of room, or the account is blocked)
 * - `busy`: serve the template section, as before
 * - `error`: a real error, 500
 */
export function regenerateFailure(err: unknown): 'unavailable' | 'busy' | 'error' {
  if (err instanceof ClaudeStopError) return 'unavailable';
  const reason = classifyClaudeError(err);
  if (reason === 'ai_model_unavailable') return 'unavailable';
  if (reason === 'ai_model_busy') return 'busy';
  return 'error';
}
