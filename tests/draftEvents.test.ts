import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { getSql } from '../src/lib/db';
import { MAX_DRAFTS_PER_RUN, selectEventsNeedingDrafts } from '../src/lib/automation/draftEvents';

test('a caption run is capped: one Claude call per event must fit the function time limit', () => {
  // Production had 176 backblasts without a draft on 2026-12-24; an uncapped
  // run made one Sonnet call for each of them.
  assert.ok(MAX_DRAFTS_PER_RUN >= 1 && MAX_DRAFTS_PER_RUN <= 10);
});

test('the caption run picks the newest backblasts without a draft, at most the cap', async () => {
  let statement = '';
  let values: unknown[] = [];
  const sql = (async (s: TemplateStringsArray, ...v: unknown[]) => {
    statement = s.join('?').replace(/\s+/g, ' ');
    values = v;
    return [{ id: 'e1' }];
  }) as unknown as ReturnType<typeof getSql>;

  const rows = await selectEventsNeedingDrafts(sql);
  assert.deepEqual(rows, [{ id: 'e1' }]);
  assert.match(statement, /NOT EXISTS \( ?SELECT 1 FROM instagram_drafts d WHERE d\.event_id = e\.id ?\)/);
  assert.match(statement, /event_kind = 'backblast'/);
  assert.match(statement, /is_deleted = false/);
  assert.match(statement, /ORDER BY e\.created_at DESC LIMIT \?/);
  assert.deepEqual(values, [MAX_DRAFTS_PER_RUN]);
});

test('the drafts cron selects through the capped query only', () => {
  const route = readFileSync('src/app/api/cron/generate-drafts/route.ts', 'utf8');
  assert.match(route, /selectEventsNeedingDrafts\(/);
  assert.doesNotMatch(route, /SELECT \* FROM f3_events/);
});
