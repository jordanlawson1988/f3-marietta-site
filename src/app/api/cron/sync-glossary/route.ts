import { NextResponse } from 'next/server';
import { CODEX_SOURCE_SHA256 } from '@/../data/f3Glossary';
import {
  CODEX_EXICON_CSV_URL,
  CODEX_LEXICON_CSV_URL,
  codexHash,
  fetchCodexCSV,
  glossaryDeployDecision,
} from '@/lib/glossary/syncGlossary';

export const dynamic = 'force-dynamic';

/**
 * Weekly (vercel.json). The glossary is regenerated from the F3 Nation Codex
 * on every build, so this cron only needs a build when the Codex changed since
 * the live one: it compares hashes first, and a quiet week costs no build.
 * `?force=1` builds regardless.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let current: string;
  try {
    const [lex, ex] = await Promise.all([fetchCodexCSV(CODEX_LEXICON_CSV_URL), fetchCodexCSV(CODEX_EXICON_CSV_URL)]);
    current = codexHash(lex, ex);
  } catch (error) {
    // Nothing to compare against; the next week's run tries again.
    console.error('[sync-glossary] Codex fetch failed:', error);
    return NextResponse.json({ error: 'Codex fetch failed' }, { status: 502 });
  }

  const force = new URL(request.url).searchParams.get('force') === '1';
  if (glossaryDeployDecision(CODEX_SOURCE_SHA256, current, force) === 'skip') {
    return NextResponse.json({ message: 'Codex unchanged since the live build; no deploy', codex_sha256: current });
  }

  const hookUrl = process.env.VERCEL_DEPLOY_HOOK_URL;
  if (!hookUrl) {
    return NextResponse.json({ error: 'VERCEL_DEPLOY_HOOK_URL not configured' }, { status: 500 });
  }

  const res = await fetch(hookUrl, { method: 'POST' });
  if (!res.ok) {
    const body = await res.text();
    return NextResponse.json({ error: 'Deploy hook failed', status: res.status, body }, { status: 502 });
  }

  const data = await res.json();
  return NextResponse.json({ message: 'Codex changed: glossary sync deploy triggered', codex_sha256: current, deployment: data });
}
