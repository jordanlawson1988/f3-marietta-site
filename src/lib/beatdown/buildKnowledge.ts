import { isAiMonthSpent, logAiEvent } from '@/lib/ai/usageLog';
import { CLAUDE_TASKS } from '@/lib/constants/aiModels';
import { getSql } from '@/lib/db';
import {
  AI_CALL_BLOCKED_LOG_TAG,
  callClaude,
  classifyClaudeError,
  describeClaudeError,
  remainingBudgetMs,
} from '@/lib/claude';
import { buildKnowledgeUserPrompt } from '@/lib/beatdown/prompts/marietta-knowledge';
import {
  KNOWLEDGE_JOB_BUDGET_MS,
  KNOWLEDGE_MAX_RETRIES,
  KNOWLEDGE_MIN_BUDGET_MS,
  buildKnowledgeRequest,
  parseKnowledgeResponse,
  qualifyingAos,
  type KnowledgeDoc,
} from '@/lib/beatdown/knowledgeRequest';
import {
  KNOWLEDGE_MAX_SOURCE_EVENTS,
  knowledgeFingerprint,
  shouldRebuildKnowledge,
  type KnowledgeSourceEvent,
  type StoredKnowledgeSource,
} from '@/lib/beatdown/knowledgeSource';

export interface BuildKnowledgeResult {
  status: 'built' | 'skipped' | 'failed';
  reason?: string;
  knowledge_id?: number;
  source_event_count?: number;
  generation_ms?: number;
  model?: string;
}

/**
 * Rebuild the region knowledge document. Never throws for a model failure:
 * it logs and returns `failed`, so the reconcile job carries on.
 *
 * @param opts.startedAt when the calling request started (Date.now()); the
 *   model call gets whatever is left of KNOWLEDGE_JOB_BUDGET_MS from then.
 */
export async function buildBeatdownKnowledge(
  opts: { force?: boolean; startedAt?: number } = {}
): Promise<BuildKnowledgeResult> {
  const sql = getSql();
  const t0 = Date.now();
  const startedAt = opts.startedAt ?? t0;

  const events = await sql`
    SELECT event_date, q_name, content_text, ao_display_name
    FROM f3_events
    WHERE event_kind = 'backblast'
      AND is_deleted = false
      AND content_text IS NOT NULL
    ORDER BY event_date DESC NULLS LAST, created_at DESC
    LIMIT ${KNOWLEDGE_MAX_SOURCE_EVENTS}
  ` as KnowledgeSourceEvent[];

  if (events.length === 0) return { status: 'skipped', reason: 'no_backblasts' };

  // Compared by content, not by count: see knowledgeFingerprint.
  const fingerprint = knowledgeFingerprint(events);
  if (!opts.force) {
    const latest = await sql`
      SELECT source_event_count, source_fingerprint, generated_at
      FROM marietta_bd_knowledge
      ORDER BY generated_at DESC
      LIMIT 1
    ` as StoredKnowledgeSource[];
    const decision = shouldRebuildKnowledge(latest[0] ?? null, events, false);
    if (!decision.rebuild) return { status: 'skipped', reason: decision.reason };
    // The month's AI budget: a scheduled rebuild waits for the 1st. An admin's
    // forced rebuild is their call.
    if (await isAiMonthSpent()) return { status: 'skipped', reason: 'ai_budget_spent' };
  }

  const grouped = new Map<string, typeof events>();
  for (const e of events) {
    const ao = e.ao_display_name || 'Unknown AO';
    const arr = grouped.get(ao) || [];
    arr.push(e);
    grouped.set(ao, arr);
  }

  const userPrompt = buildKnowledgeUserPrompt(grouped);

  const deadlineMs = remainingBudgetMs(startedAt, KNOWLEDGE_JOB_BUDGET_MS, 0);
  if (deadlineMs < KNOWLEDGE_MIN_BUDGET_MS) {
    console.warn(`[buildKnowledge] skipped: only ${deadlineMs}ms left of the job budget`);
    return { status: 'skipped', reason: 'insufficient_time' };
  }

  let parsed: KnowledgeDoc;
  let model: string;
  const details = { source_event_count: events.length };
  try {
    const result = await callClaude(buildKnowledgeRequest(userPrompt, qualifyingAos(grouped)), {
      deadlineMs,
      maxRetries: KNOWLEDGE_MAX_RETRIES,
      // Long input, long output: stream and read the final message.
      stream: true,
    });
    model = result.model;
    try {
      parsed = parseKnowledgeResponse(result.text);
    } catch (err) {
      // Paid for, but unusable: record the cost before reporting the failure.
      logAiEvent({ feature: 'knowledge_rebuild', outcome: 'failed', model, usage: result.usage, durationMs: Date.now() - t0, details: { ...details, reason: 'unusable_reply' } });
      throw err;
    }
    logAiEvent({ feature: 'knowledge_rebuild', outcome: 'ok', model, usage: result.usage, durationMs: Date.now() - t0, details });
  } catch (err) {
    if (classifyClaudeError(err) === 'ai_model_unavailable') {
      console.error(`[buildKnowledge] ${AI_CALL_BLOCKED_LOG_TAG}`, describeClaudeError(err));
    } else {
      console.error('[buildKnowledge] Claude call failed', describeClaudeError(err));
    }
    if (classifyClaudeError(err) !== null) {
      // The API refused or timed out: nothing was produced.
      logAiEvent({ feature: 'knowledge_rebuild', outcome: 'failed', model: CLAUDE_TASKS.beatdownKnowledge.model, durationMs: Date.now() - t0, details: { ...details, reason: classifyClaudeError(err) } });
    }
    // Class, status, type, code and request id only: never the provider's raw
    // error body, which would reach the reconcile log and the admin response.
    return { status: 'failed', reason: describeClaudeError(err) };
  }

  const generation_ms = Date.now() - t0;

  const inserted = await sql`
    INSERT INTO marietta_bd_knowledge (source_event_count, source_fingerprint, content, per_ao_summary, generation_model, generation_ms)
    VALUES (${events.length}, ${fingerprint}, ${parsed.content}, ${JSON.stringify(parsed.per_ao_summary)}, ${model}, ${generation_ms})
    RETURNING id
  ` as { id: number }[];

  await sql`DELETE FROM marietta_bd_knowledge WHERE generated_at < now() - interval '30 days'`;

  return {
    status: 'built',
    knowledge_id: inserted[0].id,
    source_event_count: events.length,
    generation_ms,
    model,
  };
}
