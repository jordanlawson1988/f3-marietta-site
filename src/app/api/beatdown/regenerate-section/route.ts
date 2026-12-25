import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { isPublicAiPaused, logAiEvent, warnBudgetPaused, type AiEvent } from '@/lib/ai/usageLog';
import { buildBeatdownContext, loadStaticContext } from '@/lib/beatdown/buildContext';
import { buildRegeneratePrompt } from '@/lib/beatdown/prompts/regenerate';
import { DraftParseError, UnusableDraftError, readSection } from '@/lib/beatdown/draftGuard';
import {
  AI_CALL_BLOCKED_LOG_TAG,
  ClaudeDeadlineError,
  ClaudeStopError,
  callClaude,
  describeClaudeError,
  isClaudeConfigured,
} from '@/lib/claude';
import {
  BEATDOWN_MAX_RETRIES,
  BEATDOWN_BUDGETS,
  beatdownDeadlineMs,
  buildRegenerateRequest,
  regenerateFailure,
} from '@/lib/beatdown/claudeRequests';
import { LOCAL_BEATDOWN_MODEL, buildLocalSectionFallback } from '@/lib/beatdown/localFallback';
import { AI_UNAVAILABLE_MESSAGE } from '@/types/beatdown';
import type { BeatdownDraft, BeatdownInputs, RegenerateSectionResponse } from '@/types/beatdown';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Must equal BEATDOWN_BUDGETS.regenerate.maxDurationS. The model call is
// bounded by BEATDOWN_BUDGETS.regenerate.routeBudgetMs (50s; a section takes
// about 6-7s) so a slow or stuck call still leaves time to answer.
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const rateLimited = checkRateLimit(request, { maxRequests: 20, windowMs: 60_000 });
  if (rateLimited) return rateLimited;

  const requestId = randomUUID().slice(0, 8);
  const t0 = Date.now();

  let body: { inputs: BeatdownInputs; current: BeatdownDraft; section: 'warmup' | 'thang' | 'cot' };
  try {
    body = await request.json();
  } catch {
    console.warn(`[beatdown:regen:${requestId}] validation invalid_json`);
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  if (!body?.inputs || !body?.current || !['warmup', 'thang', 'cot'].includes(body.section)) {
    console.warn(`[beatdown:regen:${requestId}] validation bad_request`);
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  console.log(`[beatdown:regen:${requestId}] start ao=${body.inputs.ao_id ?? 'none'} section=${body.section}`);

  if (!isClaudeConfigured()) {
    return NextResponse.json({ error: 'service_unavailable' }, { status: 503 });
  }

  const record = (event: Omit<AiEvent, 'feature'>) =>
    logAiEvent({
      feature: 'beatdown_regenerate',
      durationMs: Date.now() - t0,
      ...event,
      details: { ao: body.inputs.ao_display_name, section: body.section, ...event.details },
    });
  const templateSection = () => {
    const generation_ms = Date.now() - t0;
    const data = buildLocalSectionFallback(body.inputs, body.section);
    console.warn(`[beatdown:regen:${requestId}] using local fallback ${generation_ms}ms`);
    const payload: RegenerateSectionResponse = {
      section: body.section,
      data,
      generation_ms,
      model: LOCAL_BEATDOWN_MODEL,
      fallback_reason: 'ai_model_busy',
    };
    return NextResponse.json(payload);
  };

  // The public daily budget: past it the Q gets the template section.
  if (await isPublicAiPaused()) {
    warnBudgetPaused('beatdown_regenerate', requestId);
    return templateSection();
  }

  let billed: Pick<AiEvent, 'model' | 'usage'> = {};
  try {
    const ctx = await buildBeatdownContext(body.inputs);
    const staticCtx = loadStaticContext(body.inputs);
    const prompt = buildRegeneratePrompt(
      {
        inputs: body.inputs,
        aoContext: staticCtx.aoContext,
        knowledgeContent: ctx.knowledgeContent,
        recentAtAo: ctx.recentAtAo,
        exiconSubset: staticCtx.exiconSubset,
        famousBdLibrary: staticCtx.famousBdLibrary,
        selectedFamousBd: staticCtx.selectedFamousBd,
        aoIntel: ctx.aoIntel,
        usage: ctx.usage,
      },
      body.current,
      body.section
    );

    const deadlineMs = beatdownDeadlineMs('regenerate', t0);
    if (deadlineMs === null) {
      // Too little of the route budget left for a model call: take the busy path.
      const left = BEATDOWN_BUDGETS.regenerate.routeBudgetMs - (Date.now() - t0);
      console.warn(`[beatdown:regen:${requestId}] skipping model call: ${left}ms of the route budget left`);
      throw new ClaudeDeadlineError(Math.max(0, left));
    }

    const result = await callClaude(buildRegenerateRequest(prompt, body.section), {
      deadlineMs,
      maxRetries: BEATDOWN_MAX_RETRIES,
    });
    // From here the call is paid for, whatever readSection makes of the reply.
    billed = { model: result.model, usage: result.usage };

    // Unparseable reply: DraftParseError (503). Placeholder content:
    // UnusableDraftError (template section, like a busy model).
    const sectionData = readSection(result.text, body.section);
    const generation_ms = Date.now() - t0;
    console.log(
      `[beatdown:regen:${requestId}] ok ${generation_ms}ms model=${result.model}` +
        `${result.fallbackServed ? ' refusal_fallback=served' : ''}` +
        ` cache_read=${result.usage.cache_read_input_tokens ?? 0}`
    );
    record({ outcome: 'ok', ...billed });
    return NextResponse.json({ section: body.section, data: sectionData, generation_ms, model: result.model });
  } catch (err) {
    const failure = regenerateFailure(err);

    if (failure === 'unavailable') {
      // A single section cannot be rebuilt honestly from a template, so say so.
      if (err instanceof ClaudeStopError || err instanceof DraftParseError) {
        console.warn(`[beatdown:regen:${requestId}] no usable section: ${err.message}`);
      } else {
        console.error(`[beatdown:regen:${requestId}] ${AI_CALL_BLOCKED_LOG_TAG}`, describeClaudeError(err));
      }
      record({ outcome: 'failed', ...billed, details: { reason: 'unavailable' } });
      return NextResponse.json(
        { error: 'ai_unavailable', message: AI_UNAVAILABLE_MESSAGE },
        { status: 503 }
      );
    }

    if (failure === 'busy') {
      if (err instanceof UnusableDraftError) {
        console.warn(`[beatdown:regen:${requestId}] no usable section: ${err.message}`);
      } else {
        console.error(`[beatdown:regen:${requestId}] error`, describeClaudeError(err));
      }
      record({ outcome: 'fallback', ...billed, details: { reason: 'busy' } });
      return templateSection();
    }

    console.error(`[beatdown:regen:${requestId}] error`, err);
    record({ outcome: 'failed', ...billed, details: { reason: 'error' } });
    return NextResponse.json({ error: 'generation_error' }, { status: 500 });
  }
}
