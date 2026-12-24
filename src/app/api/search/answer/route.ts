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
import { checkRateLimit } from '@/lib/security/rateLimiter';
import {
  ANSWER_DEADLINE_MS,
  ANSWER_MAX_RETRIES,
  MAX_ANSWER_SOURCES,
  buildSearchAnswerRequest,
  directAnswer,
  parseSearchAnswer,
  type SearchAnswer,
} from '@/lib/search/answer';
import { cleanQuery } from '@/lib/search/query';
import { searchKnowledge } from '@/lib/search/searchKnowledge';
import type { SearchHit } from '@/lib/search/types';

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

function respond(answer: SearchAnswer, hits: SearchHit[], model: string | null) {
  const sources = answer.sourceIds
    .map((id) => hits.find((h) => h.id === id))
    .filter((h): h is SearchHit => Boolean(h));
  return NextResponse.json({ answer: answer.answer, basis: answer.basis, sources, model }, { headers: NO_STORE });
}

/**
 * POST /api/search/answer { query } — the AI answer for the home-page
 * search. Exact glossary and FAQ matches are answered from the knowledge base;
 * everything else goes to Claude (CLAUDE_TASKS.siteSearch) with the top
 * results, and Claude falls back to general F3 knowledge when they do not
 * cover the question.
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
  let docFor: Awaited<ReturnType<typeof searchKnowledge>>['docFor'];
  try {
    ({ hits, docFor } = await searchKnowledge(query, { limit: MAX_ANSWER_SOURCES }));
  } catch (error) {
    console.error(`[search:${requestId}] search failed:`, error);
    return NextResponse.json({ error: 'search_failed' }, { status: 500, headers: NO_STORE });
  }

  const top = hits[0];
  const topDoc = top ? docFor(top.id) : undefined;
  const direct = top && topDoc ? directAnswer(top, topDoc) : null;
  if (direct) return respond(direct, hits, null);

  if (!isClaudeConfigured()) {
    console.error(`[search:${requestId}] ANTHROPIC_API_KEY is not set`);
    return NextResponse.json({ error: 'ai_unavailable' }, { status: 503, headers: NO_STORE });
  }

  const docs = hits.map((h) => docFor(h.id)).filter((d): d is NonNullable<typeof d> => Boolean(d));
  console.log(`[search:${requestId}] answer "${query.slice(0, 50)}" sources=${docs.length}`);
  let result: Awaited<ReturnType<typeof callClaude>>;
  try {
    result = await callClaude(
      buildSearchAnswerRequest({ query, docs, persona: getAssistantPersona(), today: easternToday() }),
      { deadlineMs: ANSWER_DEADLINE_MS, maxRetries: ANSWER_MAX_RETRIES },
    );
  } catch (err) {
    if (err instanceof ClaudeStopError) {
      // A refusal or a cut-off reply is never shown as an answer.
      console.warn(`[search:${requestId}] ${err.message}`);
      return NextResponse.json({ error: 'no_answer' }, { status: 502, headers: NO_STORE });
    }
    const reason = classifyClaudeError(err);
    if (reason === 'ai_model_unavailable') {
      console.error(`[search:${requestId}] ${AI_CALL_BLOCKED_LOG_TAG}`, describeClaudeError(err));
    } else {
      console.error(`[search:${requestId}] answer failed`, describeClaudeError(err));
    }
    return NextResponse.json({ error: reason === 'ai_model_busy' ? 'ai_busy' : 'ai_unavailable' }, { status: 503, headers: NO_STORE });
  }

  try {
    return respond(parseSearchAnswer(result.text, docs), hits, result.model);
  } catch (err) {
    console.warn(`[search:${requestId}] unusable answer:`, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'no_answer' }, { status: 502, headers: NO_STORE });
  }
}
