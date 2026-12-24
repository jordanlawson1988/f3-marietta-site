import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanQuery, extractCoreTerm } from '../src/lib/search/query';
import { searchKnowledge } from '../src/lib/search/searchKnowledge';
import type { SearchDoc } from '../src/lib/search/types';
import { MAX_SEARCH_QUERY_LENGTH } from '../src/lib/constants/searchSources';

test('cleanQuery folds phone-keyboard quotes and spaces and caps the length', () => {
  assert.equal(cleanQuery('  What’s\u00a0a “Merkin”?  '), 'What\'s a "Merkin"?');
  assert.equal(cleanQuery('a'.repeat(500)).length, MAX_SEARCH_QUERY_LENGTH);
  assert.equal(cleanQuery('\u200b'), '');
});

test('extractCoreTerm strips the question around a term', () => {
  assert.equal(extractCoreTerm('What is a Merkin?'), 'merkin');
  assert.equal(extractCoreTerm('tell me about the COT'), 'cot');
  assert.equal(extractCoreTerm('Define EH.'), 'eh');
});

const SAT: SearchDoc = { id: 'workout:ao-germantown-sat', kind: 'workout', title: 'Germantown · Saturday 5:30am', text: 'Germantown is a Running workout every Saturday.', url: '/workouts#ao-germantown-sat', keywords: ['Germantown', 'Saturday'] };

test('the search covers the static knowledge base and the live documents together', async () => {
  const { hits, docFor } = await searchKnowledge('Saturday morning run', { loadLive: async () => [SAT] });
  assert.equal(hits[0].id, SAT.id);
  assert.equal(docFor(SAT.id)?.text, SAT.text);
  const merkin = await searchKnowledge('merkin', { loadLive: async () => [SAT] });
  assert.equal(merkin.hits[0].id, 'exicon:merkin');
  assert.equal(merkin.hits[0].exact, true);
});

test('a change in the live documents is searchable on the next query', async () => {
  const first = await searchKnowledge('Germantown', { loadLive: async () => [] });
  assert.equal(first.hits.some((h) => h.id === SAT.id), false);
  const second = await searchKnowledge('Germantown', { loadLive: async () => [SAT] });
  assert.equal(second.hits[0].id, SAT.id);
});

const bb = (id: string, date: string): SearchDoc => ({
  id: `backblast:${id}`, kind: 'backblast', title: `Beatdown · Kenmo · ${date}`, text: 'Q: Somebody. Ruck up Kennesaw Mountain.', url: `/backblasts/${id}`, keywords: ['Kenmo'], date,
});
const KENMO_WED: SearchDoc = { id: 'workout:ao-kenmo-wed', kind: 'workout', title: 'Kenmo · Wednesday 5:30am', text: 'Kenmo is a Ruck workout every Wednesday.', url: '/workouts#ao-kenmo-wed', keywords: ['Kenmo'] };
const LIVE = [KENMO_WED, bb('old', '2026-09-02'), bb('newest', '2026-12-23'), bb('mid', '2026-11-18'), bb('older', '2026-10-07')];

test('"most recent" questions put the newest matching backblasts first', async () => {
  const { hits } = await searchKnowledge("Who Q'd at Kenmo most recently?", { loadLive: async () => LIVE });
  assert.deepEqual(hits.slice(0, 3).map((h) => h.id), ['backblast:newest', 'backblast:mid', 'backblast:older']);
});

test('without asking for the latest, ranking is by relevance alone', async () => {
  const { hits } = await searchKnowledge('When is Kenmo?', { loadLive: async () => LIVE });
  assert.equal(hits[0].id, 'workout:ao-kenmo-wed');
});
