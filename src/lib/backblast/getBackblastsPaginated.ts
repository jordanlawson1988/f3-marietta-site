import { getSql } from '@/lib/db';
import type { EventKind } from '@/types/f3Event';

export interface F3EventRow {
    id: string;
    ao_display_name: string | null;
    event_kind: EventKind;
    title: string | null;
    event_date: string | null;
    /** Scheduled/recorded start time (HH:MM[:SS]); null on most Slack-ingested rows. */
    event_time: string | null;
    q_name: string | null;
    pax_count: number | null;
    content_text: string | null;
    content_html: string | null;
    /**
     * First uploaded photo URL from the Slack backblast (content_json.blocks
     * where type='image'). Null when no photo was attached — consumers fall
     * back to the region-photo pool in that case.
     */
    image_url: string | null;
    created_at: string;
}

export interface PaginatedBackblastsResult {
    rows: F3EventRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
}

export interface GetBackblastsOptions {
    page?: number;
    pageSize?: number;
    ao?: string;
    search?: string;
    eventKind?: EventKind;
}

/**
 * Fetch F3 events with server-side pagination
 * Now reads from the canonical f3_events table via Neon
 */
export async function getBackblastsPaginated(
    options: GetBackblastsOptions = {}
): Promise<PaginatedBackblastsResult> {
    const {
        page = 1,
        pageSize = 50,
        ao,
        search,
        eventKind,
    } = options;

    const offset = (page - 1) * pageSize;
    const kind = eventKind ?? 'backblast';
    const searchPattern = search ? `%${search}%` : null;

    try {
        // getSql() throws synchronously when DATABASE_URL is absent (e.g.
        // env-less CI builds) — it must live inside the try so callers get
        // the empty-result fallback instead of a failed prerender.
        const sql = getSql();

        // Slackblast lets a Q hit "New Backblast" twice for the same workout
        // (e.g. once with the wrong PAX count, then again 20min later with the
        // corrected list). We end up with two f3_events rows for the same
        // (channel, AO, date, kind). Filter the older duplicate out at read
        // time — keep the row with the highest slack_message_ts. Rows where
        // event_date IS NULL are NOT deduped (different days that lost their
        // parsed date should still each appear separately).
        const DEDUP_FILTER = sql.unsafe(`AND id NOT IN (
            SELECT id FROM (
                SELECT id, row_number() OVER (
                    PARTITION BY slack_channel_id, ao_display_name, event_date, event_kind
                    ORDER BY slack_message_ts DESC
                ) AS rn
                FROM f3_events
                WHERE event_date IS NOT NULL AND is_deleted = false
            ) ranked
            WHERE rn > 1
        )`);

        // Use separate queries for each filter combination to stay with tagged templates
        let countResult;
        let rows;

        if (ao && searchPattern) {
            countResult = await sql`SELECT count(*)::int AS total FROM f3_events WHERE is_deleted = false AND event_kind = ${kind} AND ao_display_name = ${ao} AND (q_name ILIKE ${searchPattern} OR ao_display_name ILIKE ${searchPattern} OR content_text ILIKE ${searchPattern} OR title ILIKE ${searchPattern}) ${DEDUP_FILTER}`;
            rows = await sql`SELECT id, ao_display_name, event_kind, title, event_date, event_time, q_name, pax_count, content_text, content_html, content_json, created_at FROM f3_events WHERE is_deleted = false AND event_kind = ${kind} AND ao_display_name = ${ao} AND (q_name ILIKE ${searchPattern} OR ao_display_name ILIKE ${searchPattern} OR content_text ILIKE ${searchPattern} OR title ILIKE ${searchPattern}) ${DEDUP_FILTER} ORDER BY event_date DESC NULLS LAST, created_at DESC LIMIT ${pageSize} OFFSET ${offset}`;
        } else if (ao) {
            countResult = await sql`SELECT count(*)::int AS total FROM f3_events WHERE is_deleted = false AND event_kind = ${kind} AND ao_display_name = ${ao} ${DEDUP_FILTER}`;
            rows = await sql`SELECT id, ao_display_name, event_kind, title, event_date, event_time, q_name, pax_count, content_text, content_html, content_json, created_at FROM f3_events WHERE is_deleted = false AND event_kind = ${kind} AND ao_display_name = ${ao} ${DEDUP_FILTER} ORDER BY event_date DESC NULLS LAST, created_at DESC LIMIT ${pageSize} OFFSET ${offset}`;
        } else if (searchPattern) {
            countResult = await sql`SELECT count(*)::int AS total FROM f3_events WHERE is_deleted = false AND event_kind = ${kind} AND (q_name ILIKE ${searchPattern} OR ao_display_name ILIKE ${searchPattern} OR content_text ILIKE ${searchPattern} OR title ILIKE ${searchPattern}) ${DEDUP_FILTER}`;
            rows = await sql`SELECT id, ao_display_name, event_kind, title, event_date, event_time, q_name, pax_count, content_text, content_html, content_json, created_at FROM f3_events WHERE is_deleted = false AND event_kind = ${kind} AND (q_name ILIKE ${searchPattern} OR ao_display_name ILIKE ${searchPattern} OR content_text ILIKE ${searchPattern} OR title ILIKE ${searchPattern}) ${DEDUP_FILTER} ORDER BY event_date DESC NULLS LAST, created_at DESC LIMIT ${pageSize} OFFSET ${offset}`;
        } else {
            countResult = await sql`SELECT count(*)::int AS total FROM f3_events WHERE is_deleted = false AND event_kind = ${kind} ${DEDUP_FILTER}`;
            rows = await sql`SELECT id, ao_display_name, event_kind, title, event_date, event_time, q_name, pax_count, content_text, content_html, content_json, created_at FROM f3_events WHERE is_deleted = false AND event_kind = ${kind} ${DEDUP_FILTER} ORDER BY event_date DESC NULLS LAST, created_at DESC LIMIT ${pageSize} OFFSET ${offset}`;
        }

        const total: number = countResult[0]?.total ?? 0;
        const totalPages = Math.ceil(total / pageSize);

        const enriched: F3EventRow[] = (rows as Array<Record<string, unknown>>).map((r) => ({
            id: r.id as string,
            ao_display_name: (r.ao_display_name as string | null) ?? null,
            event_kind: r.event_kind as EventKind,
            title: (r.title as string | null) ?? null,
            event_date: (r.event_date as string | null) ?? null,
            event_time: (r.event_time as string | null) ?? null,
            q_name: (r.q_name as string | null) ?? null,
            pax_count: (r.pax_count as number | null) ?? null,
            content_text: (r.content_text as string | null) ?? null,
            content_html: (r.content_html as string | null) ?? null,
            image_url: extractFirstImageUrl(r.content_json),
            created_at: r.created_at as string,
        }));

        return {
            rows: enriched,
            total,
            page,
            pageSize,
            totalPages,
        };
    } catch (error) {
        console.error('Error fetching f3_events:', error);
        return {
            rows: [],
            total: 0,
            page,
            pageSize,
            totalPages: 0,
        };
    }
}

/**
 * Get list of unique AO names for filter dropdown
 */
export async function getAOList(): Promise<string[]> {
    try {
        const sql = getSql();
        const rows = await sql`SELECT DISTINCT ao_display_name FROM f3_events WHERE is_deleted = false AND ao_display_name IS NOT NULL ORDER BY ao_display_name`;
        return rows.map((r) => r.ao_display_name as string);
    } catch (error) {
        console.error('Error fetching AO list:', error);
        return [];
    }
}

/**
 * Scan Slack Block Kit for the first uploaded image URL. Slackblast bot
 * posts photos as `{ type: 'image', image_url: 'https://storage.googleapis.com/...' }`
 * blocks inside `content_json.blocks` (mirrored from raw_envelope_json.event.blocks).
 * Returns null when no image block is present.
 */
export function extractFirstImageUrl(contentJson: unknown): string | null {
    if (!contentJson || typeof contentJson !== "object") return null;
    const blocks = (contentJson as { blocks?: unknown }).blocks;
    if (!Array.isArray(blocks)) return null;
    for (const block of blocks) {
        if (!block || typeof block !== "object") continue;
        const b = block as Record<string, unknown>;
        if (b.type !== "image") continue;
        // Direct Slackblast-style image block
        const url = b.image_url;
        if (typeof url === "string" && url.length > 0) return url;
        // Slack file-backed image block (slack_file.url_private)
        const slackFile = b.slack_file as { url_private?: string } | undefined;
        if (slackFile?.url_private) return slackFile.url_private;
    }
    return null;
}
