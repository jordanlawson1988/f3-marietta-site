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

// --- photos: every write goes through here, so this is where they reach Blob ---

const LOW = 'https://storage.googleapis.com/f3-public-images/event_instance_images/77_low_res.png';
const FULL = 'https://storage.googleapis.com/f3-public-images/event_instance_images/77.jpg';
const withPhoto = {
  slack_channel_id: 'C1', slack_message_ts: '100', event_kind: 'backblast' as const,
  content_html: `<img src="${LOW}" />`,
  content_json: {
    blocks: [
      { type: 'image', image_url: LOW },
      { type: 'actions', elements: [{ action_id: 'edit-backblast', value: JSON.stringify({ file_ids: ['F1'], boyband_file: [FULL], boyband_file_low_rez: [LOW] }) }] },
    ],
  },
  raw_envelope_json: { event: { blocks: [{ type: 'image', image_url: LOW }] } },
  attendees: [], qs: [], blocks: [],
};

/** Answers the lookup of the saved message with `saved`, and records the write. */
function photoSql(saved: unknown) {
  const writes: unknown[][] = [];
  let reads = 0;
  const sql = ((s: TemplateStringsArray, ...v: unknown[]) => {
    if (s.join('').trimStart().startsWith('SELECT')) {
      reads++;
      return Promise.resolve(saved ? [{ content_json: saved }] : []);
    }
    writes.push(v);
    return Promise.resolve([{ id: 'row-1' }]);
  }) as unknown as Parameters<typeof upsertF3Event>[0];
  return { sql, writes, reads: () => reads };
}

const photoDeps = (puts: string[]) => ({
  fetchFn: (async () => new Response(new Uint8Array([0xff, 0xd8, 0xff]))) as unknown as typeof fetch,
  putFn: async (path: string) => {
    puts.push(path);
    return { url: `https://s.public.blob.vercel-storage.com/${path}` };
  },
});

test('a new Slackblast photo is saved with its Blob links, and the raw Slack payload stays as sent', async () => {
  const { sql, writes } = photoSql(null);
  const puts: string[] = [];
  await upsertF3Event(sql, withPhoto, 'Kenmo', undefined, photoDeps(puts));
  assert.deepEqual(puts.sort(), ['backblasts/F1.jpg', 'backblasts/F1_low_res.jpg']);
  const saved = writes[0].filter((v): v is string => typeof v === 'string');
  const html = saved.find((v) => v.startsWith('<img'));
  assert.equal(html, '<img src="https://s.public.blob.vercel-storage.com/backblasts/F1_low_res.jpg" />');
  assert.ok(saved.some((v) => v.includes('"original_url":"https://s.public.blob.vercel-storage.com/backblasts/F1.jpg"')));
  assert.ok(saved.includes(JSON.stringify(withPhoto.raw_envelope_json)));
});

test('re-reading a saved message keeps its Blob links without copying again', async () => {
  const first = photoSql(null);
  await upsertF3Event(first.sql, withPhoto, 'Kenmo', undefined, photoDeps([]));
  const savedJson = first.writes[0].find((v) => typeof v === 'string' && v.includes('original_url')) as string;

  const puts: string[] = [];
  const second = photoSql(JSON.parse(savedJson));
  await upsertF3Event(second.sql, withPhoto, 'Kenmo', undefined, photoDeps(puts));
  assert.deepEqual(puts, []);
  assert.ok(second.writes[0].includes(savedJson));
});

test('a message without a photo costs no extra query', async () => {
  const { sql, reads } = photoSql(null);
  await upsertF3Event(sql, { ...withPhoto, content_json: { blocks: [] } }, 'Kenmo');
  assert.equal(reads(), 0);
});

test('the Slack webhook answers before it does any work, so copying a photo cannot run past the 3-second limit', () => {
  const route = readFileSync('src/app/api/slack/events/route.ts', 'utf8');
  assert.match(route, /after\(async \(\) => \{\s*try \{\s*await handleSlackEvent\(/);
  assert.equal(route.match(/await handleSlackEvent\(/g)?.length, 1);
});
