import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { buildBeatdownContext, loadStaticContext } from '@/lib/beatdown/buildContext';
import { BEATDOWN_SYSTEM_INSTRUCTION } from '@/lib/beatdown/prompts/system';
import { buildRegeneratePrompt } from '@/lib/beatdown/prompts/regenerate';
import { stripCodeFences } from '@/lib/beatdown/parseResponse';
import {
  GEMINI_BILLING_LOG_TAG,
  generateGeminiContent,
  isBillingGeminiError,
  isTransientGeminiError,
  summarizeGeminiError,
} from '@/lib/ai/gemini';
import { LOCAL_BEATDOWN_MODEL, buildLocalSectionFallback } from '@/lib/beatdown/localFallback';
import { AI_UNAVAILABLE_MESSAGE } from '@/types/beatdown';
import type { BeatdownDraft, BeatdownInputs, BeatdownSections, RegenerateSectionResponse } from '@/types/beatdown';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// gemini-3.1-pro-preview with thinking can exceed default function limits.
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

  if (!process.env.GOOGLE_AI_API_KEY) {
    return NextResponse.json({ error: 'service_unavailable' }, { status: 503 });
  }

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
        recentExercises: ctx.recentExercises,
      },
      body.current,
      body.section
    );

    const { response: resp, model } = await generateGeminiContent({
      contents: prompt,
      systemInstruction: BEATDOWN_SYSTEM_INSTRUCTION,
      reasoning: 'low',
      maxOutputTokens: 1536,
      legacy: { temperature: 0.8, topP: 0.9, thinkingBudget: 256 },
    }, {
      logPrefix: `[beatdown:regen:${requestId}]`,
    });

    const text = resp.text || '';
    const sectionData = JSON.parse(stripCodeFences(text)) as BeatdownSections[typeof body.section];
    const generation_ms = Date.now() - t0;
    console.log(`[beatdown:regen:${requestId}] ok ${generation_ms}ms model=${model}`);
    return NextResponse.json({ section: body.section, data: sectionData, generation_ms, model });
  } catch (err) {
    if (isBillingGeminiError(err)) {
      // A single section cannot be rebuilt honestly from a template, so say so.
      console.error(`[beatdown:regen:${requestId}] ${GEMINI_BILLING_LOG_TAG}`, summarizeGeminiError(err));
      return NextResponse.json(
        { error: 'ai_unavailable', message: AI_UNAVAILABLE_MESSAGE },
        { status: 503 }
      );
    }
    console.error(`[beatdown:regen:${requestId}] error`, err);
    if (isTransientGeminiError(err)) {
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
    }
    return NextResponse.json({ error: 'generation_error' }, { status: 500 });
  }
}
