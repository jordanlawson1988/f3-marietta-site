import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { loadAiUsageReport } from '@/lib/ai/usageReport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/ai-usage: the AI usage report for the admin console. */
export async function GET(request: NextRequest) {
  const { error } = await requireAdmin(request);
  if (error) return error;
  try {
    return NextResponse.json(await loadAiUsageReport(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[ai-usage] report failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'report_failed' }, { status: 500 });
  }
}
