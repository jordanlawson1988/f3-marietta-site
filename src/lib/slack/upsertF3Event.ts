import type { getSql } from '@/lib/db';
import type { NormalizedEvent } from '@/types/f3Event';
import type { RehostDeps } from '@/lib/slack/slackImages';
import { storeSlackblastPhotos } from '@/lib/slack/storeSlackblastPhotos';

/**
 * The one write path into f3_events, shared by the live Slack event handler
 * and the nightly reconcile. Returns the row id.
 *
 * Parsed details fall back to the stored value: a message re-read or edited
 * without its Slackblast metadata must not blank what was recorded earlier.
 * Content is the message itself, so it is always replaced, except that
 * Slackblast photo links are swapped for our own Blob copies on the way in.
 */
export async function upsertF3Event(
  sql: ReturnType<typeof getSql>,
  incoming: NormalizedEvent,
  aoDisplayName: string,
  editTs?: string,
  photoDeps?: RehostDeps
): Promise<string | null> {
  const event = await storeSlackblastPhotos(
    incoming,
    async () => {
      const saved = await sql`
        SELECT content_json FROM f3_events
        WHERE slack_channel_id = ${incoming.slack_channel_id} AND slack_message_ts = ${incoming.slack_message_ts}
      `;
      return saved[0]?.content_json;
    },
    photoDeps
  );
  const rows = await sql`
    INSERT INTO f3_events (slack_channel_id, slack_message_ts, slack_permalink, ao_display_name, event_kind, title, event_date, event_time, location_text, q_slack_user_id, q_name, pax_count, content_text, content_html, content_json, raw_envelope_json, last_slack_edit_ts, is_deleted)
    VALUES (${event.slack_channel_id}, ${event.slack_message_ts}, ${event.slack_permalink || null}, ${aoDisplayName}, ${event.event_kind}, ${event.title || null}, ${event.event_date || null}, ${event.event_time || null}, ${event.location_text || null}, ${event.q_slack_user_id || null}, ${event.q_name || null}, ${event.pax_count || null}, ${event.content_text || null}, ${event.content_html || null}, ${JSON.stringify(event.content_json)}, ${JSON.stringify(event.raw_envelope_json)}, ${editTs || null}, ${false})
    ON CONFLICT (slack_channel_id, slack_message_ts) DO UPDATE SET
      slack_permalink = COALESCE(EXCLUDED.slack_permalink, f3_events.slack_permalink),
      ao_display_name = EXCLUDED.ao_display_name,
      event_kind = EXCLUDED.event_kind,
      title = COALESCE(EXCLUDED.title, f3_events.title),
      event_date = COALESCE(EXCLUDED.event_date, f3_events.event_date),
      event_time = COALESCE(EXCLUDED.event_time, f3_events.event_time),
      location_text = COALESCE(EXCLUDED.location_text, f3_events.location_text),
      q_slack_user_id = COALESCE(EXCLUDED.q_slack_user_id, f3_events.q_slack_user_id),
      q_name = COALESCE(EXCLUDED.q_name, f3_events.q_name),
      pax_count = COALESCE(EXCLUDED.pax_count, f3_events.pax_count),
      content_text = EXCLUDED.content_text,
      content_html = EXCLUDED.content_html,
      content_json = EXCLUDED.content_json,
      raw_envelope_json = EXCLUDED.raw_envelope_json,
      last_slack_edit_ts = COALESCE(EXCLUDED.last_slack_edit_ts, f3_events.last_slack_edit_ts),
      is_deleted = EXCLUDED.is_deleted,
      updated_at = now()
    RETURNING id
  `;
  return (rows[0]?.id as string | undefined) ?? null;
}
