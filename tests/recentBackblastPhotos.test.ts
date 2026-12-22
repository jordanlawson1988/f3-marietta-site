import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { getSql } from '../src/lib/db';
import { getRecentBackblastPhotosWithMeta } from '../src/lib/backblast/getRecentBackblastPhotos';

test('eventDate is a YYYY-MM-DD string even though the driver returns a Date', async () => {
  const row = {
    content_json: { blocks: [{ type: 'image', image_url: 'https://example.com/a.jpg' }] },
    event_date: new Date('2026-12-17T00:00:00Z'), ao_display_name: 'Kenmo',
  };
  const sql = (async () => [row]) as unknown as ReturnType<typeof getSql>;
  const [photo] = await getRecentBackblastPhotosWithMeta(1, sql);
  assert.equal(photo.eventDate, '2026-12-17');
});
