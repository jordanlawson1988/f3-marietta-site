import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, expandQuery } from '../src/lib/search/tokenize';
import { buildIndex, searchIndex } from '../src/lib/search/bm25';
import type { SearchDoc } from '../src/lib/search/types';

test('HIM in capitals is the F3 word, not the pronoun', () => {
  // "him" is a filler word, so "What is a HIM?" used to search for nothing
  // and the glossary entry for HIM could not be found by its own name.
  assert.deepEqual(tokenize('What is a HIM?'), ['f3him']);
  assert.deepEqual(tokenize('HIMs lead'), ['f3him', 'lead']);
  assert.deepEqual(tokenize('Tell him to bring gloves'), ['bring', 'glove']);
  // Typed in lowercase, a question with nothing else in it still means the term.
  assert.deepEqual(expandQuery('what is a him').map((t) => t.term), ['f3him']);
  assert.ok(!expandQuery('can I bring him along').some((t) => t.term === 'f3him'));
});

test('tokenize lowercases, drops stopwords and folds plurals and smart quotes', () => {
  assert.deepEqual(tokenize('What are the MERKINS?'), ['merkin']);
  assert.deepEqual(tokenize('Who Q’d Kenmo?'), ['qd', 'kenmo']);
  assert.deepEqual(tokenize('the of and a'), []);
  assert.deepEqual(tokenize('burpees, coupons & 11s'), ['burpee', 'coupon', '11']);
});

test('the same word stems the same way in a question and in a document', () => {
  assert.deepEqual(tokenize('running'), tokenize('runs'));
  assert.deepEqual(tokenize('injuries'), tokenize('injury'));
});

test('query expansion adds F3 words for everyday ones, at lower weight', () => {
  const terms = expandQuery('how many push-ups');
  assert.ok(terms.some((t) => t.term === 'merkin' && t.weight < 1));
  assert.ok(terms.some((t) => t.term === 'push' && t.weight === 1));
});

const DOCS: SearchDoc[] = [
  { id: 'lexicon:merkin', kind: 'exicon', title: 'Merkin', text: 'The F3 term for a standard push-up.' },
  { id: 'faq:cost', kind: 'faq', title: 'How much does it cost?', text: 'Nothing. F3 workouts are always free.' },
  { id: 'lexicon:q', kind: 'lexicon', title: 'Q', text: 'The leader of a workout. Do a merkin count when you Q.' },
  { id: 'guide:gloves', kind: 'guide', title: 'Gloves', text: 'Wear gloves in the cold; merkins on frozen asphalt hurt.', keywords: ['winter'] },
];

test('a title match outranks a passing mention in the body', () => {
  const hits = searchIndex(buildIndex(DOCS), 'merkin');
  assert.equal(hits[0].id, 'lexicon:merkin');
  assert.ok(hits.length >= 2);
});

test('an everyday word finds the F3 term through expansion', () => {
  assert.equal(searchIndex(buildIndex(DOCS), 'pushups')[0].id, 'lexicon:merkin');
  assert.equal(searchIndex(buildIndex(DOCS), 'is it free')[0].id, 'faq:cost');
});

test('keywords count, and a question with only stopwords finds nothing', () => {
  assert.equal(searchIndex(buildIndex(DOCS), 'winter')[0].id, 'guide:gloves');
  assert.deepEqual(searchIndex(buildIndex(DOCS), 'what is the'), []);
  assert.deepEqual(searchIndex(buildIndex(DOCS), ''), []);
});

test('hits carry a snippet around the matched words, not the whole document', () => {
  const long = 'Intro. '.repeat(60) + 'The Coupon is a cinder block you carry. ' + 'More. '.repeat(60);
  const [hit] = searchIndex(buildIndex([{ id: 'guide:c', kind: 'guide', title: 'Gear', text: long }]), 'coupon');
  assert.match(hit.snippet, /Coupon is a cinder block/);
  assert.ok(hit.snippet.length <= 240);
});

test('limit caps the hits', () => {
  assert.equal(searchIndex(buildIndex(DOCS), 'merkin', { limit: 1 }).length, 1);
});
