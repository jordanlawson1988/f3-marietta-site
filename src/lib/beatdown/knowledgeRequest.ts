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

const AO_INTEL_FIELDS = ['top_exercises', 'common_formats', 'voice_samples', 'crowd_pleasers', 'recent_trends'] as const;

/** AOs with enough backblasts for a summary, in archive order. */
export function qualifyingAos(grouped: Map<string, unknown[]>): string[] {
  return [...grouped]
    .filter(([, events]) => events.length >= KNOWLEDGE_MIN_AO_BACKBLASTS)
    .map(([ao]) => ao);
}

/**
 * per_ao_summary goes over the wire as a list with one entry per AO, and
 * parseKnowledgeResponse turns it back into the "<AO name>: intel" map the
 * table and the builder read. Keying the AOs as fixed object properties
 * repeated the intel block once per AO, and with six AOs the API refused the
 * request (400 "The compiled grammar is too large", 2026-12-24). Here the block
 * appears once and the AO names are an enum, so the grammar stays small.
 */
export function knowledgeSchema(aoNames: string[]): JsonSchema {
  // An empty enum is not a valid schema; with no qualifying AOs the prompt
  // asks for an empty list, and any name the model still sends is kept.
  const ao = aoNames.length > 0 ? { type: 'string', enum: aoNames } : { type: 'string' };
  return {
    type: 'object',
    properties: {
      content: { type: 'string' },
      per_ao_summary: {
        type: 'array',
        items: {
          type: 'object',
          properties: { ao, ...Object.fromEntries(AO_INTEL_FIELDS.map((field) => [field, STRING_LIST])) },
          required: ['ao', ...AO_INTEL_FIELDS],
          additionalProperties: false,
        },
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

/**
 * Second line of defense behind the schema. Throws on anything unusable.
 * Returns the stored contract: content plus a map keyed by AO display name.
 */
export function parseKnowledgeResponse(text: string): KnowledgeDoc {
  const parsed = JSON.parse(text) as { content?: unknown; per_ao_summary?: unknown } | null;
  if (!parsed || typeof parsed.content !== 'string' || parsed.content.trim() === '') {
    throw new Error('Knowledge response has no content');
  }
  const list = parsed.per_ao_summary;
  if (!Array.isArray(list)) {
    throw new Error('Knowledge response per_ao_summary is not a list');
  }
  const per_ao_summary: Record<string, AoIntel> = {};
  for (const entry of list as Record<string, unknown>[]) {
    if (!entry || typeof entry.ao !== 'string' || entry.ao.trim() === '') {
      throw new Error('Knowledge response per_ao_summary entry has no ao');
    }
    const { ao, ...intel } = entry;
    per_ao_summary[ao as string] = intel as unknown as AoIntel;
  }
  return { content: parsed.content, per_ao_summary };
}
