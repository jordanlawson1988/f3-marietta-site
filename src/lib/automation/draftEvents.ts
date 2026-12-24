import type { getSql } from '@/lib/db';
import type { F3Event } from '@/types/f3Event';

/**
 * Most Instagram drafts one run creates. Each draft is one Claude call of
 * several seconds, so a run with no cap (176 backblasts had no draft on
 * 2026-12-24) runs past the function time limit and pays for every call.
 * Older backblasts are picked up by later runs, newest first.
 */
export const MAX_DRAFTS_PER_RUN = 5;

/** The newest backblasts that have no draft yet, at most MAX_DRAFTS_PER_RUN. */
export async function selectEventsNeedingDrafts(sql: ReturnType<typeof getSql>): Promise<F3Event[]> {
  const rows = await sql`
    SELECT e.* FROM f3_events e
    WHERE e.event_kind = 'backblast'
      AND e.is_deleted = false
      AND NOT EXISTS (SELECT 1 FROM instagram_drafts d WHERE d.event_id = e.id)
    ORDER BY e.created_at DESC
    LIMIT ${MAX_DRAFTS_PER_RUN}
  `;
  return rows as F3Event[];
}
