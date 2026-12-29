import { after, NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { SEARCH_BACKBLASTS_TAG } from '@/lib/search/liveCorpus';
import { getSql } from '@/lib/db';
import { verifySlackSignature } from '@/lib/slack/slackVerify';
import { normalizeSlackMessage } from '@/lib/slack/normalizeSlackMessage';
import { triageSlackEvent } from '@/lib/slack/triageSlackEvent';
import { upsertF3Event } from '@/lib/slack/upsertF3Event';
import { extractSlackImageFiles, rehostSlackImageFiles, appendImageBlocks } from '@/lib/slack/slackImages';
import type { NormalizedEvent } from '@/types/f3Event';

// Covers the work done after the response, mainly copying a photo to Blob.
export const maxDuration = 60;

// Slack event types
interface SlackEvent {
    type: string;
    subtype?: string;
    channel: string;
    ts: string;
    thread_ts?: string;  // Present if this is a thread reply
    text?: string;
    user?: string;
    bot_id?: string;
    app_id?: string;
    message?: {
        ts: string;
        thread_ts?: string;  // Present if this is a thread reply
        text?: string;
        user?: string;
        bot_id?: string;
    };
    previous_message?: {
        ts: string;
    };
}

interface SlackEventPayload {
    type: 'url_verification' | 'event_callback';
    challenge?: string;
    token?: string;
    event?: SlackEvent;
}

/**
 * POST /api/slack/events
 * Handles Slack Events API webhooks for backblast and preblast messages
 */
export async function POST(request: NextRequest) {
    try {
        // Get raw body for signature verification
        const rawBody = await request.text();

        // Verify Slack signature
        const signingSecret = process.env.SLACK_SIGNING_SECRET;
        if (!signingSecret) {
            console.error('SLACK_SIGNING_SECRET not configured');
            return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
        }

        const signature = request.headers.get('x-slack-signature') || '';
        const timestamp = request.headers.get('x-slack-request-timestamp') || '';

        if (!verifySlackSignature(signingSecret, signature, timestamp, rawBody)) {
            console.error('Invalid Slack signature');
            return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
        }

        // Parse the payload
        const payload: SlackEventPayload = JSON.parse(rawBody);

        // Handle URL verification challenge (used when setting up Events API)
        if (payload.type === 'url_verification') {
            return NextResponse.json({ challenge: payload.challenge });
        }

        // Handle event callbacks
        if (payload.type === 'event_callback' && payload.event) {
            // Slack retries anything not answered within 3 seconds, and copying
            // a photo can take longer, so answer first and work afterwards.
            const event = payload.event;
            after(async () => {
                try {
                    await handleSlackEvent(event, rawBody);
                } catch (error) {
                    console.error('Error processing Slack event:', error);
                }
            });
        }

        // Always respond 200 quickly to acknowledge receipt
        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error('Error processing Slack event:', error);
        // Still return 200 to prevent Slack from retrying
        return NextResponse.json({ ok: true });
    }
}

async function handleSlackEvent(event: SlackEvent, rawPayload: string) {
    const { type, subtype, channel, ts } = event;

    // Triage on the raw payload BEFORE any database access. Most events are
    // ordinary channel chatter; classifying first keeps them from waking the
    // Neon endpoint (each wake burns ~5 min of compute before autosuspend).
    const triage = triageSlackEvent(event, rawPayload);
    if (triage.action === 'ignore') {
        console.log('[slack/events] ignored:', { reason: triage.reason, type, subtype, channel, ts });
        return;
    }

    // Only backblasts/preblasts/deletions reach the allowlist check.
    const aoChannel = await getAOChannel(channel);
    if (!aoChannel) {
        console.log('Channel not in allowlist:', channel);
        return;
    }
    console.log('Channel matched:', aoChannel.ao_display_name);

    if (triage.action === 'delete') {
        console.log('Processing message deletion');
        await handleMessageDeleted(channel, triage.previousTs);
        return;
    }

    console.log(`Message identified as ${triage.kind}${triage.editTs ? ' (edit)' : ''}, upserting...`);
    await handleF3EventUpsert(aoChannel.ao_display_name, rawPayload, triage.editTs);
}

async function getAOChannel(slackChannelId: string) {
    const sql = getSql();
    const rows = await sql`SELECT * FROM ao_channels WHERE slack_channel_id = ${slackChannelId} AND is_enabled = true`;
    return rows[0] || null;
}

/**
 * Upsert to canonical f3_events table with full normalization
 */
async function handleF3EventUpsert(
    aoDisplayName: string,
    rawPayload: string,
    editTs?: string
) {
    try {
        // Normalize the Slack message
        const normalized = await normalizeSlackMessage(rawPayload, aoDisplayName);

        // Re-host any human-uploaded photos (Slack file attachments) to Vercel
        // Blob and inject image blocks so the display surfaces them. Non-fatal.
        try {
            const envelope = JSON.parse(rawPayload);
            const msg = envelope?.event?.message || envelope?.event || {};
            const imageFiles = extractSlackImageFiles(msg);
            if (imageFiles.length > 0) {
                const urls = await rehostSlackImageFiles(imageFiles);
                if (urls.length > 0) {
                    normalized.content_json = appendImageBlocks(normalized.content_json, urls);
                }
            }
        } catch (photoErr) {
            console.error('[slack/events] photo rehost failed (non-fatal):', photoErr);
        }

        const eventId = await upsertF3Event(getSql(), normalized, aoDisplayName, editTs);
        if (!eventId) {
            console.error('Error upserting f3_event: no rows returned');
            return;
        }

        console.log(`F3 Event upserted: ${eventId} (${normalized.event_kind})`);

        // Upsert child records
        if (eventId) {
            await upsertChildRecords(eventId, normalized);
        }

        // Trigger revalidation — home carries BackblastsPreviewSection,
        // ImpactSection background, JoinCTASection background, and the
        // Muster Log count, so it needs to refresh alongside /backblasts.
        // /about pulls recent backblast photos into both galleries.
        revalidatePath('/');
        revalidatePath('/backblasts');
        revalidatePath('/about');
        // The knowledge search indexes recent backblasts.
        revalidateTag(SEARCH_BACKBLASTS_TAG, 'max');
        if (eventId) {
            revalidatePath(`/backblasts/${eventId}`);
        }

    } catch (error) {
        console.error('Error in handleF3EventUpsert:', error);
    }
}

/**
 * Upsert child records (attendees, qs, blocks)
 */
async function upsertChildRecords(eventId: string, normalized: NormalizedEvent) {
    const sql = getSql();

    // Delete existing child records first (idempotent replace)
    await Promise.all([
        sql`DELETE FROM f3_event_attendees WHERE event_id = ${eventId}`,
        sql`DELETE FROM f3_event_qs WHERE event_id = ${eventId}`,
        sql`DELETE FROM slack_message_blocks WHERE event_id = ${eventId}`,
    ]);

    // Insert attendees
    if (normalized.attendees.length > 0) {
        for (const a of normalized.attendees) {
            try {
                await sql`INSERT INTO f3_event_attendees (event_id, attendee_external_id, attendee_slack_user_id) VALUES (${eventId}, ${a.external_id || null}, ${a.slack_user_id || null})`;
            } catch (error) {
                console.error('Error inserting attendee:', error);
            }
        }
    }

    // Insert Qs
    if (normalized.qs.length > 0) {
        for (const q of normalized.qs) {
            try {
                await sql`INSERT INTO f3_event_qs (event_id, q_external_id, q_slack_user_id) VALUES (${eventId}, ${q.external_id || null}, ${q.slack_user_id || null})`;
            } catch (error) {
                console.error('Error inserting Q:', error);
            }
        }
    }

    // Insert blocks
    if (normalized.blocks.length > 0) {
        for (const block of normalized.blocks) {
            try {
                const blockRows = await sql`INSERT INTO slack_message_blocks (event_id, block_index, block_type, block_id, block_json) VALUES (${eventId}, ${block.index}, ${block.type || null}, ${block.id || null}, ${JSON.stringify(block.json)}) RETURNING id`;

                // Insert block elements
                if (blockRows[0]?.id && block.elements && block.elements.length > 0) {
                    for (const el of block.elements) {
                        try {
                            await sql`INSERT INTO slack_block_elements (block_row_id, element_index, element_type, element_json) VALUES (${blockRows[0].id}, ${el.index}, ${el.type || null}, ${JSON.stringify(el.json)})`;
                        } catch (elError) {
                            console.error('Error inserting element:', elError);
                        }
                    }
                }
            } catch (blockError) {
                console.error('Error inserting block:', blockError);
            }
        }
    }
}

async function handleMessageDeleted(channelId: string, messageTs: string) {
    try {
        const sql = getSql();
        const rows = await sql`UPDATE f3_events SET is_deleted = true, updated_at = now() WHERE slack_channel_id = ${channelId} AND slack_message_ts = ${messageTs} RETURNING id`;
        if (rows[0]) console.log(`Soft deleted: ${rows[0].id}`);
    } catch (error) {
        console.error('Error soft-deleting f3_event:', error);
    }

    revalidatePath('/');
    revalidatePath('/backblasts');
    revalidatePath('/about');
    revalidateTag(SEARCH_BACKBLASTS_TAG, 'max');
}

