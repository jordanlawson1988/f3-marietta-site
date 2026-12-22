import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { getSql } from '../src/lib/db';
import { upsertF3Event } from '../src/lib/slack/upsertF3Event';
import { normalizeSlackMessage } from '../src/lib/slack/normalizeSlackMessage';
import type { NormalizedEvent } from '../src/types/f3Event';

const event: NormalizedEvent = {
  slack_channel_id: 'C1', slack_message_ts: '100', event_kind: 'backblast',
  content_json: {}, raw_envelope_json: {}, attendees: [], qs: [], blocks: [],
};

test('upsert: parsed details survive an edit that lost them, content is replaced, id comes back', async () => {
  let statement = '';
  const sql = (async (s: TemplateStringsArray) => {
    statement = s.join('?').replace(/\s+/g, ' ');
    return [{ id: 'e1' }];
  }) as unknown as ReturnType<typeof getSql>;
  assert.equal(await upsertF3Event(sql, event, 'Kenmo', '101'), 'e1');
  for (const col of ['title', 'event_date', 'event_time', 'location_text', 'q_slack_user_id', 'q_name', 'pax_count', 'last_slack_edit_ts']) {
    assert.ok(statement.includes(`${col} = COALESCE(EXCLUDED.${col}, f3_events.${col})`), `${col} can be blanked`);
  }
  assert.ok(statement.includes('content_text = EXCLUDED.content_text'));
});

test('both Slack write paths use the one upsert', () => {
  for (const f of ['src/app/api/slack/events/route.ts', 'src/lib/slack/reconcileChannels.ts']) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /INSERT INTO f3_events /, f);
  }
});

test('PAX count falls back to the COUNT line in the message blocks', async () => {
  const n = await normalizeSlackMessage(JSON.stringify({ event: {
    type: 'message', channel: 'C1', ts: '100', bot_id: 'B1', text: 'Backblast! X',
    metadata: { event_type: 'backblast', event_payload: { title: 'X', count: '' } },
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: '*Backblast! X*\n*DATE*: 2026-12-22\n*COUNT*: 9' } }],
  } }), 'Kenmo');
  assert.equal(n.pax_count, 9);
});
