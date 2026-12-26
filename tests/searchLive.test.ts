import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { backblastDocs, workoutDocs } from '../src/lib/search/liveCorpus';
import { buildIndex, searchIndex } from '../src/lib/search/bm25';
import { getStaticDocs } from '../src/lib/search/staticCorpus';
import { dayName } from '../src/lib/workouts/scheduleDisplay';

const WORKOUTS = [
  { ao_name: 'Germantown', workout_type: 'Running', day_of_week: 6, start_time: '05:30:00', end_time: '06:15:00', location_name: 'Laurel Park', address: '151 Manget St, Marietta, GA', region_name: 'Marietta' },
  { ao_name: 'The Battlefield', workout_type: 'Bootcamp', day_of_week: 2, start_time: '05:30:00', end_time: '06:15:00', location_name: 'Marietta High School', address: '1171 Whitlock Ave NW, Marietta, GA', region_name: 'Marietta' },
  { ao_name: 'The Battlefield', workout_type: 'Bootcamp', day_of_week: 4, start_time: '05:30:00', end_time: '06:15:00', location_name: 'Marietta High School', address: '1171 Whitlock Ave NW, Marietta, GA', region_name: 'Marietta' },
  { ao_name: 'Kenmo', workout_type: 'Ruck', day_of_week: 3, start_time: '05:30:00', end_time: '06:30:00', location_name: null, address: 'Kennesaw Mountain', region_name: 'Marietta' },
];

test('day names follow the ISO weekday the schedule stores', () => {
  assert.equal(dayName(1), 'Monday');
  assert.equal(dayName(6), 'Saturday');
  assert.equal(dayName(7), 'Sunday');
});

test('each schedule row becomes a workout document that links to its card', () => {
  const docs = workoutDocs(WORKOUTS);
  assert.equal(docs.length, 4);
  const g = docs.find((d) => d.id === 'workout:ao-germantown-sat')!;
  assert.equal(g.kind, 'workout');
  // The card is per AO: one card lists every day the AO meets.
  assert.equal(g.url, '/workouts#ao-germantown');
  assert.match(g.title, /Germantown · Saturday 5:30am/);
  assert.match(g.text, /Running/);
  assert.match(g.text, /Laurel Park, 151 Manget St, Marietta, GA/);
  assert.match(g.text, /5:30am to 6:15am/);
  const k = docs.find((d) => d.id === 'workout:ao-kenmo-wed')!;
  assert.match(k.text, /at Kennesaw Mountain\./);
});

test('schedule questions find the live workout, not a glossary entry', () => {
  const index = buildIndex([...getStaticDocs(), ...workoutDocs(WORKOUTS)]);
  const top = (q: string) => searchIndex(index, q, { limit: 3 }).map((h) => h.id);
  assert.ok(top('Is there a workout on Saturday?').includes('workout:ao-germantown-sat'), top('Is there a workout on Saturday?').join());
  assert.ok(top('when does The Battlefield meet').some((id) => id.startsWith('workout:ao-the-battlefield')));
  assert.ok(top('rucking').includes('workout:ao-kenmo-wed'), top('rucking').join());
  assert.ok(top('Where does The Battlefield meet?').some((id) => id.startsWith('workout:ao-the-battlefield')), top('Where does The Battlefield meet?').join());
});

const BACKBLASTS = [
  { id: 'b1', title: 'Hill Repeats', ao_display_name: 'Kenmo', event_date: '2026-12-20', q_name: 'Hoover', pax_count: 9, content_text: 'Ten PAX posted. Hill repeats up the mountain, then merkins at the top.' },
  { id: 'b2', title: null, ao_display_name: 'The Battlefield', event_date: null, q_name: null, pax_count: null, content_text: 'x'.repeat(3000) },
];

test('recent backblasts become documents with the Q, the AO and the date', () => {
  const docs = backblastDocs(BACKBLASTS);
  const b1 = docs.find((d) => d.id === 'backblast:b1')!;
  assert.equal(b1.kind, 'backblast');
  assert.equal(b1.url, '/backblasts/b1');
  assert.match(b1.title, /Hill Repeats · Kenmo · Dec 20, 2026/);
  assert.match(b1.text, /Q: Hoover\. 9 PAX\./);
  assert.deepEqual(b1.keywords, ['Kenmo', 'Hoover']);
  const b2 = docs.find((d) => d.id === 'backblast:b2')!;
  assert.match(b2.title, /^Backblast · The Battlefield$/);
  const sameAsAo = backblastDocs([{ ...BACKBLASTS[0], title: 'Kenmo' }])[0];
  assert.equal(sameAsAo.title, 'Kenmo · Dec 20, 2026', 'a title that is just the AO name is not repeated');
  assert.ok(b2.text.length <= 1_000, 'body is capped');
});

test('a new, edited or deleted backblast clears the search cache, as it clears the pages', () => {
  const route = readFileSync('src/app/api/slack/events/route.ts', 'utf8');
  const upsert = route.slice(route.indexOf('async function handleF3EventUpsert'), route.indexOf('async function handleMessageDeleted'));
  const del = route.slice(route.indexOf('async function handleMessageDeleted'));
  assert.match(upsert, /revalidateTag\(SEARCH_BACKBLASTS_TAG/);
  assert.match(del, /revalidateTag\(SEARCH_BACKBLASTS_TAG/);
});

test('the search reads one row per workout when Slackblast posted a backblast twice', () => {
  const src = readFileSync('src/lib/search/liveCorpus.ts', 'utf8');
  assert.match(src, /DISTINCT ON \(slack_channel_id, ao_display_name, COALESCE\(event_date::text, id::text\)\)/);
});

test('the knowledge files ship with every route that reads them at runtime', () => {
  const config = readFileSync('next.config.ts', 'utf8');
  for (const route of ['/api/search', '/api/search/answer', '/api/assistant']) {
    assert.ok(config.includes(`'${route}': ['./data/**/*.md']`) || config.includes(`"${route}": ["./data/**/*.md"]`), route);
  }
});
