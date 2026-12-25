import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getSql } from '@/lib/db';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { isPublicAiPaused, logAiEvent, warnBudgetPaused } from '@/lib/ai/usageLog';
import { buildBeatdownContext, loadStaticContext, type BeatdownContext } from '@/lib/beatdown/buildContext';
import { shapeIntel } from '@/lib/beatdown/intel';
import { partialDraft, partialDraftKey } from '@/lib/beatdown/partialDraft';
import {
  BEATDOWN_STREAM_CONTENT_TYPE,
  encodeStreamEvent,
  wantsDraftStream,
  type GenerateStreamEvent,
} from '@/lib/beatdown/stream';
import { buildUserPrompt } from '@/lib/beatdown/prompts/user';
import { readDraft } from '@/lib/beatdown/draftGuard';
import {
  AI_CALL_BLOCKED_LOG_TAG,
  ClaudeDeadlineError,
  ClaudeStopError,
  callClaude,
  describeClaudeError,
} from '@/lib/claude';
import {
  BEATDOWN_MAX_RETRIES,
  BEATDOWN_BUDGETS,
  beatdownDeadlineMs,
  buildGenerateRequest,
  generateFallbackReason,
} from '@/lib/beatdown/claudeRequests';
import { LOCAL_BEATDOWN_MODEL, buildLocalBeatdownFallback } from '@/lib/beatdown/localFallback';
import {
  DEFAULT_LENGTH_MIN,
  MIN_LENGTH_MIN,
  MAX_LENGTH_MIN,
  type BeatdownInputs,
  type BeatdownEquipment,
  type BeatdownFocus,
  type BeatdownIntel,
  type BeatdownTheme,
  type FallbackReason,
  type GenerateBeatdownResponse,
} from '@/types/beatdown';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Must equal BEATDOWN_BUDGETS.generate.maxDurationS. The model call is bounded
// by BEATDOWN_BUDGETS.generate.routeBudgetMs (100s; a 90-minute beatdown took
// 36-38s) so a slow or stuck call still leaves time to serve the template draft.
export const maxDuration = 120;

const VALID_FOCUS: BeatdownFocus[] = ['full', 'legs', 'core', 'upper', 'cardio'];
const VALID_EQUIPMENT: BeatdownEquipment[] = ['bodyweight', 'coupon', 'sandbag', 'kettlebell', 'sled'];
const VALID_THEME = ['fng-friendly', 'holiday', 'q-school', 'birthday-q', 'ruck', 'honor'] as const;

const GENERATION_FAILED = 'Generation failed. Please try again.';

interface GenerateJob {
  inputs: BeatdownInputs;
  ctx: BeatdownContext;
  intel: BeatdownIntel;
  userPrompt: string;
  requestId: string;
  t0: number;
}

type GenerateResult = { served: true; payload: GenerateBeatdownResponse } | { served: false };

/**
 * POST /api/beatdown/generate. A client that sends
 * `Accept: application/x-ndjson` gets the draft as it is written (intel,
 * partial drafts, then the final response; see lib/beatdown/stream.ts). Any
 * other client gets the final response as JSON, as before.
 */
export async function POST(request: NextRequest) {
  const requestId = randomUUID().slice(0, 8);
  const t0 = Date.now();

  const rateLimited = checkRateLimit(request, { maxRequests: 10, windowMs: 60_000 });
  if (rateLimited) return rateLimited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const inputs = await validateInputs(body, requestId);
  if ('error' in inputs) {
    if (inputs.error === 'lookup_failed') {
      return NextResponse.json(
        { error: 'lookup_failed', message: 'Beatdown Builder is temporarily unavailable.' },
        { status: 503 }
      );
    }
    console.warn(`[beatdown:${requestId}] validation`, inputs.error, inputs.field);
    return NextResponse.json(inputs, { status: 400 });
  }

  console.log(`[beatdown:${requestId}] start ao=${inputs.ao_id ?? 'none'} focus=${inputs.focus} length=${inputs.length_min}`);

  const ctx = await buildBeatdownContext(inputs);
  const staticCtx = loadStaticContext(inputs);

  // The provenance strip renders server truth, not a client recomputation of
  // what it thinks it sent.
  const intel = shapeIntel({
    aoDisplayName: inputs.ao_display_name,
    onFile: ctx.onFile,
    knowledge: ctx.knowledge,
    knowledgeStale: ctx.knowledgeStale,
    aoIntel: ctx.aoIntel,
    usage: ctx.usage,
    recent: ctx.recentAtAo.map((r) => ({ event_date: r.event_date, q_name: r.q_name, title: r.title })),
  });

  const userPrompt = buildUserPrompt({
    inputs,
    aoContext: staticCtx.aoContext,
    knowledgeContent: ctx.knowledgeContent,
    recentAtAo: ctx.recentAtAo,
    exiconSubset: staticCtx.exiconSubset,
    famousBdLibrary: staticCtx.famousBdLibrary,
    selectedFamousBd: staticCtx.selectedFamousBd,
    aoIntel: ctx.aoIntel,
    usage: ctx.usage,
  });

  const job: GenerateJob = { inputs, ctx, intel, userPrompt, requestId, t0 };

  if (!wantsDraftStream(request)) {
    const result = await runGenerate(job);
    return result.served
      ? NextResponse.json(result.payload)
      : NextResponse.json({ error: 'generation_error', message: GENERATION_FAILED }, { status: 500 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // If the Q closes the tab the stream is gone; the call still finishes
      // (and is recorded), it just has nowhere to write.
      let open = true;
      const send = (event: GenerateStreamEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(encodeStreamEvent(event)));
        } catch {
          open = false;
        }
      };

      send({ type: 'intel', intel });
      let shown = '';
      const result = await runGenerate(job, (text) => {
        const draft = partialDraft(text);
        const key = partialDraftKey(draft);
        if (key === shown) return;
        shown = key;
        send({ type: 'partial', draft });
      });
      send(result.served ? { type: 'done', payload: result.payload } : { type: 'error', message: GENERATION_FAILED });
      if (open) {
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': `${BEATDOWN_STREAM_CONTENT_TYPE}; charset=utf-8`,
      // no-transform and X-Accel-Buffering keep proxies from holding the lines back.
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

/**
 * One generation, start to finish. Never throws: every failure but a bug ends
 * in the template draft. A missing ANTHROPIC_API_KEY surfaces from callClaude
 * as ClaudeNotConfiguredError (unavailable, tagged log); too little budget
 * left skips the call (busy). `onText`, when given, streams the reply.
 */
async function runGenerate(job: GenerateJob, onText?: (textSoFar: string) => void): Promise<GenerateResult> {
  const { inputs, ctx, intel, userPrompt, requestId, t0 } = job;
  const details = {
    ao: inputs.ao_display_name,
    focus: inputs.focus,
    theme: inputs.theme,
    length_min: inputs.length_min,
    knowledge_version: ctx.knowledgeVersion,
    streamed: Boolean(onText),
  };

  const template = (fallbackReason: FallbackReason): GenerateResult => {
    const draft = buildLocalBeatdownFallback(inputs);
    const generation_ms = Date.now() - t0;
    console.warn(`[beatdown:${requestId}] using local fallback reason=${fallbackReason} ${generation_ms}ms`);
    return {
      served: true,
      payload: {
        title: draft.title,
        sections: draft.sections,
        generation_ms,
        model: LOCAL_BEATDOWN_MODEL,
        knowledge_version: ctx.knowledgeVersion,
        intel,
        fallback_reason: fallbackReason,
      },
    };
  };

  try {
    // The public daily budget: past it the Q still gets the template draft.
    if (await isPublicAiPaused()) {
      warnBudgetPaused('beatdown_generate', requestId);
      return template('ai_model_busy');
    }

    const deadlineMs = beatdownDeadlineMs('generate', t0);
    if (deadlineMs === null) {
      const left = BEATDOWN_BUDGETS.generate.routeBudgetMs - (Date.now() - t0);
      console.warn(`[beatdown:${requestId}] skipping model call: ${left}ms of the route budget left`);
      throw new ClaudeDeadlineError(Math.max(0, left));
    }

    const result = await callClaude(buildGenerateRequest(userPrompt, inputs.length_min), {
      deadlineMs,
      maxRetries: BEATDOWN_MAX_RETRIES,
      ...(onText ? { onText } : {}),
    });

    // Parse, then reject empty or placeholder content (DraftParseError /
    // UnusableDraftError, both served as the template).
    let draft;
    try {
      draft = readDraft(result.text);
    } catch (err) {
      // The model was called and billed even though its draft is unusable.
      logAiEvent({
        feature: 'beatdown_generate',
        outcome: 'fallback',
        model: result.model,
        usage: result.usage,
        durationMs: Date.now() - t0,
        details: { ...details, reason: 'unusable_draft' },
      });
      console.warn(`[beatdown:${requestId}] no usable draft: ${err instanceof Error ? err.message : err}`);
      return template('ai_model_busy');
    }
    const generation_ms = Date.now() - t0;

    console.log(
      `[beatdown:${requestId}] ok ${generation_ms}ms model=${result.model}` +
        `${result.fallbackServed ? ' refusal_fallback=served' : ''}` +
        ` cache_read=${result.usage.cache_read_input_tokens ?? 0}`
    );
    logAiEvent({
      feature: 'beatdown_generate',
      outcome: 'ok',
      model: result.model,
      usage: result.usage,
      durationMs: generation_ms,
      details,
    });
    return {
      served: true,
      payload: {
        title: draft.title,
        sections: draft.sections,
        generation_ms,
        model: result.model,
        knowledge_version: ctx.knowledgeVersion,
        intel,
      },
    };
  } catch (err) {
    const fallbackReason = generateFallbackReason(err);
    if (!fallbackReason) {
      console.error(`[beatdown:${requestId}] generate error`, err);
      logAiEvent({ feature: 'beatdown_generate', outcome: 'failed', durationMs: Date.now() - t0, details });
      return { served: false };
    }

    if (fallbackReason === 'ai_model_unavailable') {
      // Owner action required (credit, key, permission, or a request the API
      // rejects). Error level and a fixed tag so one Vercel log search finds
      // every occurrence.
      console.error(
        `[beatdown:${requestId}] ${AI_CALL_BLOCKED_LOG_TAG} serving local fallback`,
        describeClaudeError(err)
      );
    } else if (err instanceof ClaudeStopError) {
      console.warn(`[beatdown:${requestId}] no usable draft: ${err.message}`);
    } else {
      console.error(`[beatdown:${requestId}] generate error`, describeClaudeError(err));
    }

    logAiEvent({
      feature: 'beatdown_generate',
      outcome: 'fallback',
      durationMs: Date.now() - t0,
      details: { ...details, reason: fallbackReason },
    });
    return template(fallbackReason);
  }
}

async function validateInputs(raw: unknown, requestId: string): Promise<BeatdownInputs | { error: string; field?: string }> {
  if (!raw || typeof raw !== 'object') return { error: 'bad_request' };
  const r = raw as Record<string, unknown>;

  const rawAoId = typeof r.ao_id === 'string' ? r.ao_id : '';
  let ao_id: string | null = null;
  let ao_display_name: string | null = null;
  if (rawAoId) {
    let aoRows: { id: string; ao_display_name: string }[];
    try {
      const sql = getSql();
      aoRows = await sql`SELECT id, ao_display_name FROM ao_channels WHERE id = ${rawAoId} AND is_enabled = true LIMIT 1` as { id: string; ao_display_name: string }[];
    } catch (err) {
      console.error(`[beatdown:${requestId}] db lookup failed`, err);
      return { error: 'lookup_failed', field: 'ao_id' };
    }
    if (aoRows.length === 0) return { error: 'invalid_ao', field: 'ao_id' };
    ao_id = aoRows[0].id;
    ao_display_name = aoRows[0].ao_display_name;
  }

  if (typeof r.focus !== 'string' || !VALID_FOCUS.includes(r.focus as BeatdownFocus)) {
    return { error: 'invalid_focus', field: 'focus' };
  }
  const focus = r.focus as BeatdownFocus;

  let theme: BeatdownTheme = null;
  if (typeof r.theme === 'string' && r.theme.length > 0) {
    if (!(VALID_THEME as readonly string[]).includes(r.theme)) return { error: 'invalid_theme', field: 'theme' };
    theme = r.theme as BeatdownTheme;
  }

  const equipment = Array.isArray(r.equipment) ? r.equipment.filter((e): e is BeatdownEquipment => VALID_EQUIPMENT.includes(e as BeatdownEquipment)) : [];
  if (equipment.length === 0) equipment.push('bodyweight');

  const famous_bd = typeof r.famous_bd === 'string' && r.famous_bd ? r.famous_bd : null;

  let q_notes = typeof r.q_notes === 'string' ? r.q_notes : '';
  if (q_notes.length > 1000) q_notes = q_notes.slice(0, 1000);

  let length_min = DEFAULT_LENGTH_MIN;
  if (typeof r.length_min === 'number' && Number.isFinite(r.length_min)) {
    length_min = Math.min(MAX_LENGTH_MIN, Math.max(MIN_LENGTH_MIN, Math.round(r.length_min)));
  }

  return { ao_id, ao_display_name, focus, theme, equipment, famous_bd, q_notes, length_min };
}
