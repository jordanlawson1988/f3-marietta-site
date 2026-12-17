import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { buildBeatdownKnowledge } from '@/lib/beatdown/buildKnowledge';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// The rebuild reads up to 500 backblasts with claude-opus-5-5 at medium effort.
// It is bounded by KNOWLEDGE_JOB_BUDGET_MS (270s from the start of this
// request); 300 is the ceiling that budget assumes.
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const { error } = await requireAdmin(request);
  if (error) return error;
  const result = await buildBeatdownKnowledge({ force: true, startedAt });
  return NextResponse.json(result);
}
