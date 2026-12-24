import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knowledgeContext, relatedEntriesFrom, relatedPagesFrom } from '../src/lib/assistant/searchContext';
import type { KnowledgeSearchResult } from '../src/lib/search/searchKnowledge';
import type { SearchDoc, SearchHit } from '../src/lib/search/types';

function result(docs: SearchDoc[]): KnowledgeSearchResult {
  const hits: SearchHit[] = docs.map((d, i) => ({ id: d.id, kind: d.kind, title: d.title, snippet: '', url: d.url, score: 10 - i }));
  return { hits, docFor: (id) => docs.find((d) => d.id === id) };
}

const SAT: SearchDoc = { id: 'workout:ao-germantown-sat', kind: 'workout', title: 'Germantown · Saturday 5:30am', text: 'Running.', url: '/workouts#ao-germantown-sat' };
const FAQ: SearchDoc = { id: 'faq:how-long-is-a-workout', kind: 'faq', title: 'How long is a workout?', text: '45 minutes.', url: '/faq#how-long-is-a-workout' };
const term = (id: string, title: string): SearchDoc => ({ id: `lexicon:${id}`, kind: 'lexicon', title, text: 't', url: `/glossary#${id}` });

test('the context names today, the schedule rule and each result with its source', () => {
  const ctx = knowledgeContext(result([SAT, FAQ]), new Date('2026-12-24T15:00:00Z'));
  assert.match(ctx, /^Today is Thursday, December 24, 2026 \(Eastern time\)\./);
  assert.match(ctx, /Only state AO days, times and places that appear below/);
  assert.match(ctx, /\[Workout\] Germantown · Saturday 5:30am \(\/workouts#ao-germantown-sat\)\nRunning\./);
  assert.match(ctx, /\[FAQ\] How long is a workout\?/);
});

test('glossary chips only when a term ranks near the top', () => {
  // "Saturday morning": schedule and FAQ lead; "Morning Wood" must not ride along.
  const schedule = result([SAT, FAQ, { ...SAT, id: 'workout:x' }, { ...FAQ, id: 'faq:y' }, term('morning-wood', 'Morning Wood')]);
  assert.deepEqual(relatedEntriesFrom(schedule), []);
  const csaup = result([term('csaup', 'CSAUP'), FAQ]);
  assert.deepEqual(relatedEntriesFrom(csaup), [{ type: 'Lexicon', term: 'CSAUP', slug: 'csaup', url: '/glossary#csaup' }]);
});

test('related pages: up to three non-glossary results with a link, no repeats', () => {
  const pages = relatedPagesFrom(result([SAT, term('ao', 'AO'), FAQ, { ...FAQ, id: 'faq:dup' }, { ...SAT, id: 'workout:z', url: '/workouts#z', title: 'Z' }]));
  assert.deepEqual(pages, [
    { title: 'Germantown · Saturday 5:30am', url: '/workouts#ao-germantown-sat' },
    { title: 'How long is a workout?', url: '/faq#how-long-is-a-workout' },
    { title: 'Z', url: '/workouts#z' },
  ]);
});
