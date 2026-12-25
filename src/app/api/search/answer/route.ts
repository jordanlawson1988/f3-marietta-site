import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getAssistantPersona } from '@/../data/f3Knowledge';
import {
  AI_CALL_BLOCKED_LOG_TAG,
  ClaudeStopError,
  callClaude,
  classifyClaudeError,
  describeClaudeError,
  isClaudeConfigured,
} from '@/lib/claude';
import { CLAUDE_TASKS } from '@/lib/constants/aiModels';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { isPublicAiPaused, logAiEvent, warnBudgetPaused, type AiEvent } from '@/lib/ai/usageLog';
import {
  ANSWER_DEADLINE_MS,
  ANSWER_MAX_RETRIES,
  MAX_ANSWER_SOURCES,
  buildSearchAnswerRequest,
  directAnswer,
  parseSearchAnswer,
  type SearchAnswer,
} from '@/lib/search/answer';
import { makeSnippet } from '@/lib/search/bm25';
import { cleanQuery } from '@/lib/search/query';
import { searchKnowledge } from '@/lib/search/searchKnowledge';
import { getFaqDocs } from '@/lib/search/staticCorpus';
import type { SearchDoc, SearchHit } from '@/lib/search/types';

export const runtime = 'nodejs';
// The model call is bounded by ANSWER_DEADLINE_MS (20s).
export const maxDuration = 30;

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Today in Eastern time, e.g. "Thursday, December 24, 2026". */
function easternToday(): string {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/New_York',
  });
}

type DocFor = (id: string) => SearchDoc | undefined;

/**
 * The cited sources as results. An FAQ entry the model picked from the prompt
 * may not be among the keyword hits, so it is built from the document.
 */
function citedSources(answer: SearchAnswer, hits: SearchHit[], docFor: DocFor): SearchHit[] {
  const sources: SearchHit[] = [];
  for (const id of answer.sourceIds) {
    const hit = hits.find((h) => h.id === id);
    if (hit) {
      sources.push(hit);
      continue;
    }
    const doc = docFor(id);
    if (!doc) continue;
    sources.push({
      id: doc.id,
      kind: doc.kind,
      title: doc.title,
      snippet: makeSnippet(doc.text, []),
      ...(doc.url ? { url: doc.url } : {}),
      score: 0,
    });
  }
  return sources;
}

function respond(answer: SearchAnswer, sources: SearchHit[], model: string | null) {
  return NextResponse.json({ answer: answer.answer, basis: answer.basis, sources, model }, { headers: NO_STORE });
}

/**
 * POST /api/search/answer { query } — the AI answer for the home-page
 * search. Exact glossary and FAQ matches are answered from the knowledge base;
 * everything else goes to Claude (CLAUDE_TASKS.siteSearch) with the top
 * results and the whole FAQ, and Claude falls back to general F3 knowledge
 * when neither covers the question. Every request is written to the AI usage
 * log (the question and how it ended, never who asked).
 */
export async function POST(request: NextRequest) {
  const requestId = randomUUID().slice(0, 8);

  const limited = checkRateLimit(request, { maxRequests: 10, windowMs: 60_000 });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400, headers: NO_STORE });
  }
  const raw = (body as { query?: unknown } | null)?.query;
  const query = typeof raw === 'string' ? cleanQuery(raw) : '';
  if (!query) return NextResponse.json({ error: 'invalid_query' }, { status: 400, headers: NO_STORE });

  let hits: SearchHit[];
  let docFor: DocFor;
  try {
    ({ hits, docFor } = await searchKnowledge(query, { limit: MAX_ANSWER_SOURCES }));
  } catch (error) {
    console.error(`[search:${requestId}] search failed:`, error);
    return NextResponse.json({ error: 'search_failed' }, { status: 500, headers: NO_STORE });
  }

  const started = Date.now();
  const record = (event: Omit<AiEvent, 'feature' | 'question'>) =>
    logAiEvent({ feature: 'site_search', question: query, durationMs: Date.now() - started, ...event });

  const top = hits[0];
  const topDoc = top ? docFor(top.id) : undefined;
  const direct = top && topDoc ? directAnswer(top, topDoc, query) : null;
  if (direct) {
    record({ outcome: 'direct', details: { sources: direct.sourceIds } });
    return respond(direct, citedSources(direct, hits, docFor), null);
  }

  if (!isClaudeConfigured()) {
    console.error(`[search:${requestId}] ANTHROPIC_API_KEY is not set`);
    record({ outcome: 'failed', details: { reason: 'not_configured' } });
    return NextResponse.json({ error: 'ai_unavailable' }, { status: 503, headers: NO_STORE });
  }

  // The public daily budget: past it, the page still shows the results.
  if (await isPublicAiPaused()) {
    warnBudgetPaused('site_search', requestId);
    return NextResponse.json({ error: 'ai_paused' }, { status: 503, headers: NO_STORE });
  }

  const docs = hits.map((h) => docFor(h.id)).filter((d): d is NonNullable<typeof d> => Boolean(d));
  const faq = getFaqDocs();
  console.log(`[search:${requestId}] answer "${query.slice(0, 50)}" sources=${docs.length}`);
  let result: Awaited<ReturnType<typeof callClaude>>;
  try {
    result = await callClaude(
      buildSearchAnswerRequest({ query, docs, persona: getAssistantPersona(), today: easternToday(), faq }),
      { deadlineMs: ANSWER_DEADLINE_MS, maxRetries: ANSWER_MAX_RETRIES },
    );
  } catch (err) {
    if (err instanceof ClaudeStopError) {
      // A refusal or a cut-off reply is never shown as an answer.
      console.warn(`[search:${requestId}] ${err.message}`);
      record({ outcome: 'failed', model: CLAUDE_TASKS.siteSearch.model, details: { reason: `stop:${err.stopReason ?? 'unknown'}` } });
      return NextResponse.json({ error: 'no_answer' }, { status: 502, headers: NO_STORE });
    }
    const reason = classifyClaudeError(err);
    if (reason === 'ai_model_unavailable') {
      console.error(`[search:${requestId}] ${AI_CALL_BLOCKED_LOG_TAG}`, describeClaudeError(err));
    } else {
      console.error(`[search:${requestId}] answer failed`, describeClaudeError(err));
    }
    record({ outcome: 'failed', details: { reason: reason ?? 'error' } });
    return NextResponse.json({ error: reason === 'ai_model_busy' ? 'ai_busy' : 'ai_unavailable' }, { status: 503, headers: NO_STORE });
  }

  let answer: SearchAnswer;
  try {
    answer = parseSearchAnswer(result.text, docs, faq);
  } catch (err) {
    console.warn(`[search:${requestId}] unusable answer:`, err instanceof Error ? err.message : err);
    record({ outcome: 'failed', model: result.model, usage: result.usage, details: { reason: 'unusable_answer' } });
    return NextResponse.json({ error: 'no_answer' }, { status: 502, headers: NO_STORE });
  }
  record({
    outcome: answer.basis,
    model: result.model,
    usage: result.usage,
    details: { sources: answer.sourceIds, top_hits: hits.slice(0, 3).map((h) => h.id) },
  });
  return respond(answer, citedSources(answer, hits, docFor), result.model);
}
