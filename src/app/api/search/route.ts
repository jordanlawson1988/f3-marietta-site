import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/rateLimiter';
import { cleanQuery } from '@/lib/search/query';
import { searchKnowledge } from '@/lib/search/searchKnowledge';

// Reads the knowledge markdown with fs.
export const runtime = 'nodejs';

/** Results shown under the home-page search box. */
const RESULT_LIMIT = 8;

/**
 * GET /api/search?q=… — ranked knowledge-base results, no AI call. The
 * home page shows these right away while /api/search/answer writes the
 * answer.
 */
export async function GET(request: NextRequest) {
  const limited = checkRateLimit(request, { maxRequests: 30, windowMs: 60_000 });
  if (limited) return limited;

  const query = cleanQuery(request.nextUrl.searchParams.get('q') ?? '');
  if (!query) {
    return NextResponse.json({ error: 'invalid_query' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  try {
    const { hits } = await searchKnowledge(query, { limit: RESULT_LIMIT });
    return NextResponse.json(
      { query, hits },
      // Same question, same results until the next deploy or data refresh.
      { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600' } },
    );
  } catch (error) {
    console.error('[search] failed:', error);
    return NextResponse.json({ error: 'search_failed' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
