import { buildClaudeRequest, type ClaudeRequest, type JsonSchema } from '@/lib/claude';
import { CLAUDE_TASKS } from '@/lib/constants/aiModels';
import {
  KNOWLEDGE_MIN_AO_BACKBLASTS,
  KNOWLEDGE_SYSTEM_INSTRUCTION,
} from '@/lib/beatdown/prompts/marietta-knowledge';
import type { AoIntel } from '@/types/beatdown';

/**
 * Time the knowledge rebuild may use, measured from the start of the calling
 * request. Both callers (/api/slack/reconcile and /api/admin/build-bd-knowledge)
 * run with maxDuration = 300; the last 30s are kept for the insert and the
 * response, so a slow call is cut off and logged rather than killing the job.
 */
export const KNOWLEDGE_JOB_BUDGET_MS = 270_000;
/**
 * Reading up to 500 backblasts at medium effort is not a sub-minute call. With
 * less time than this left, skip the rebuild (it runs again tomorrow) instead
 * of paying for a request that will be cut off.
 */
export const KNOWLEDGE_MIN_BUDGET_MS = 90_000;
export const KNOWLEDGE_MAX_RETRIES = 1;
/** Medium-effort thinking plus a ~6000-char document and the per-AO lists. */
const KNOWLEDGE_MAX_TOKENS = 32_000;

const STRING_LIST = { type: 'array', items: { type: 'string' } } as const;

const AO_INTEL_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    top_exercises: STRING_LIST,
    common_formats: STRING_LIST,
    voice_samples: STRING_LIST,
    crowd_pleasers: STRING_LIST,
    recent_trends: STRING_LIST,
  },
  required: ['top_exercises', 'common_formats', 'voice_samples', 'crowd_pleasers', 'recent_trends'],
  additionalProperties: false,
};

/** AOs with enough backblasts for a summary, in archive order. */
export function qualifyingAos(grouped: Map<string, unknown[]>): string[] {
  return [...grouped]
    .filter(([, events]) => events.length >= KNOWLEDGE_MIN_AO_BACKBLASTS)
    .map(([ao]) => ao);
}

/**
 * Structured outputs require additionalProperties: false on every object, so
 * an open "<AO name>: intel" map cannot be expressed. The AO names are known
 * from the input, so they become fixed, required keys: the reply keeps the
 * exact per_ao_summary shape the table and the builder already read.
 */
export function knowledgeSchema(aoNames: string[]): JsonSchema {
  return {
    type: 'object',
    properties: {
      content: { type: 'string' },
      per_ao_summary: {
        type: 'object',
        properties: Object.fromEntries(aoNames.map((ao) => [ao, AO_INTEL_SCHEMA])),
        required: aoNames,
        additionalProperties: false,
      },
    },
    required: ['content', 'per_ao_summary'],
    additionalProperties: false,
  };
}

/**
 * A daily background job: no prompt caching (the next run is a day away, so a
 * cache write would never be read back). Sent streaming by the caller.
 */
export function buildKnowledgeRequest(userPrompt: string, aoNames: string[]): ClaudeRequest {
  return buildClaudeRequest(CLAUDE_TASKS.beatdownKnowledge, {
    system: KNOWLEDGE_SYSTEM_INSTRUCTION,
    user: userPrompt,
    maxTokens: KNOWLEDGE_MAX_TOKENS,
    schema: knowledgeSchema(aoNames),
  });
}

export interface KnowledgeDoc {
  content: string;
  per_ao_summary: Record<string, AoIntel>;
}

/** Second line of defense behind the schema. Throws on anything unusable. */
export function parseKnowledgeResponse(text: string): KnowledgeDoc {
  const parsed = JSON.parse(text) as Partial<KnowledgeDoc> | null;
  if (!parsed || typeof parsed.content !== 'string' || parsed.content.trim() === '') {
    throw new Error('Knowledge response has no content');
  }
  const summary = parsed.per_ao_summary;
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) {
    throw new Error('Knowledge response per_ao_summary is not an object');
  }
  return { content: parsed.content, per_ao_summary: summary };
}
