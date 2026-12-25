import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { reconcileEnabledChannels } from '@/lib/slack/reconcileChannels';

// This endpoint is called by Vercel Cron as a safety net
// to catch any missed Slack events

// Vercel Cron configuration - runs at 2 AM EST daily
export const dynamic = 'force-dynamic';
// Reconcile also rebuilds beatdown knowledge (claude-opus-5-5, medium effort,
// up to 500 backblasts in the prompt) when new backblasts landed, after the
// per-channel Slack history fetches. That call is bounded by
// KNOWLEDGE_JOB_BUDGET_MS (270s from the start of this request) and is skipped
// when too little of it is left; 300 is the ceiling that budget assumes.
export const maxDuration = 300;

/**
 * GET /api/slack/reconcile
 * Called by Vercel Cron to reconcile f3_events from Slack
 */
export async function GET(request: NextRequest) {
    const startedAt = Date.now();

    // Verify cron secret
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) {
        return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
    }
    const authHeader = request.headers.get('authorization');
    if (authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const { processed, errors, channels, notInChannel } = await reconcileEnabledChannels();

        // Revalidate home + backblasts — reconciliation can insert many
        // historical rows so both surfaces may have drifted.
        revalidatePath('/');
        revalidatePath('/backblasts');

        // AI Beatdown Builder: rebuild knowledge if reconcile produced new backblasts.
        if (process.env.SKIP_BD_KNOWLEDGE !== '1') {
          try {
            const { buildBeatdownKnowledge } = await import('@/lib/beatdown/buildKnowledge');
            const knowledgeResult = await buildBeatdownKnowledge({ startedAt });
            console.log('[reconcile] bd-knowledge', knowledgeResult);
          } catch (knowledgeErr) {
            console.error('[reconcile] bd-knowledge build failed (non-fatal)', knowledgeErr);
          }
        }

        // Housekeeping for the AI usage log (never throws).
        const { pruneAiEvents } = await import('@/lib/ai/usageLog');
        await pruneAiEvents();

        return NextResponse.json({
            ok: true,
            processed,
            errors,
            channels,
            notInChannel,
        });
    } catch (error) {
        console.error('Reconciliation error:', error);
        return NextResponse.json({ error: 'Reconciliation failed' }, { status: 500 });
    }
}
