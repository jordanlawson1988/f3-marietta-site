import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GLOSSARY_EXICON_FOLDERS,
  GLOSSARY_LEXICON_FOLDERS,
  PLACEHOLDER_FOLDERS,
  SEARCH_ONLY_FOLDERS,
} from '../src/lib/constants/kbFolders';
import { SEARCH_SOURCE_KINDS } from '../src/lib/constants/searchSources';
import { getStaticDocs, getStaticIndex } from '../src/lib/search/staticCorpus';
import { searchIndex } from '../src/lib/search/bm25';

const KB = path.join(process.cwd(), 'data', 'content');

test('every knowledge-base folder with content is searchable, through exactly one index', () => {
  const listed = [
    ...GLOSSARY_LEXICON_FOLDERS,
    ...GLOSSARY_EXICON_FOLDERS,
    ...Object.keys(SEARCH_ONLY_FOLDERS),
    ...PLACEHOLDER_FOLDERS,
  ];
  assert.equal(new Set(listed).size, listed.length, 'a folder is listed twice');
  const folders = fs.readdirSync(KB, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.deepEqual([...folders].sort(), [...listed].sort());
  for (const folder of PLACEHOLDER_FOLDERS) {
    const md = fs.readdirSync(path.join(KB, folder)).filter((f) => f.endsWith('.md') && f !== 'README.md');
    assert.deepEqual(md, [], `${folder} has content now: move it to SEARCH_ONLY_FOLDERS`);
  }
});

test('the corpus has the glossary, the FAQ, the gear guides, the famous beatdowns and the site pages', () => {
  const docs = getStaticDocs();
  const count = (prefix: string) => docs.filter((d) => d.id.startsWith(prefix)).length;
  assert.ok(count('lexicon:') > 700);
  assert.ok(count('exicon:') > 700);
  assert.ok(count('faq:') >= 50, `faq ${count('faq:')}`);
  assert.ok(count('guide:gear/') >= 45);
  assert.ok(count('guide:famous-beatdowns/') >= 12);
  assert.ok(docs.some((d) => d.url === '/workouts'));
  assert.equal(new Set(docs.map((d) => d.id)).size, docs.length, 'ids are unique');
  for (const d of docs) {
    assert.ok((SEARCH_SOURCE_KINDS as readonly string[]).includes(d.kind), d.id);
    assert.ok(d.title.trim(), `${d.id} has no title`);
    assert.doesNotMatch(d.text, /^---|###|\]\(/, `${d.id} still carries markdown`);
  }
  assert.equal(docs.some((d) => /README/i.test(d.id)), false);
});

test('no placeholder text ships as an answer', () => {
  const bad = getStaticDocs().filter((d) => /\bTBD\b|\bTODO\b|lorem ipsum/i.test(`${d.title} ${d.text}`));
  assert.deepEqual(bad.map((d) => d.id), []);
});

/**
 * The retrieval eval: real questions and the document that has to come back
 * near the top. A ranking change that drops one of these fails here.
 */
const GOLDEN: [query: string, expectedId: string, within: number][] = [
  ['What is a Merkin?', 'exicon:merkin', 1],
  ["what's a CSAUP", 'lexicon:csaup', 1],
  ['How much does it cost?', 'faq:how-much-does-it-cost', 3],
  ['is it free', 'faq:how-much-does-it-cost', 3],
  ['Is F3 for women too?', 'faq:is-f3-for-women-too', 2],
  ['What should I wear?', 'faq:what-should-i-wear', 2],
  ['what if it is raining', 'faq:what-if-its-raining', 2],
  ['Can I bring a friend?', 'faq:can-i-bring-a-friend', 2],
  ['How do I become a Q?', 'faq:how-do-i-become-a-q', 3],
  ['What does F3 stand for?', 'faq:what-does-f3-stand-for', 3],
  ['is it a religious thing', 'faq:is-it-a-religious-group', 3],
  ['will I have to pray', 'faq:will-i-be-forced-to-pray', 3],
  ['I hurt my knee, can I still come?', 'faq:what-if-i-have-an-injury', 5],
  ["I'm out of shape, should I wait?", 'faq:im-out-of-shape-should-i-wait', 3],
  ['How long is a workout?', 'faq:how-long-is-a-workout', 3],
  ['how old do you have to be', 'faq:how-old-do-i-have-to-be', 3],
  ['do I need to sign up', 'faq:do-i-need-to-sign-up', 3],
  ['what happens at my first workout', 'faq:what-happens-at-my-first-workout', 3],
  ['who is the nantan', 'faq:who-is-the-nantan', 3],
  ['what is coffeeteria', 'faq:what-is-coffeeteria', 3],
  ['Murph', 'guide:famous-beatdowns/murph', 3],
  ['what is a balaclava', 'guide:gear/balaclava', 2],
  ['ski mask for the cold', 'guide:gear/balaclava', 5],
  ['where can I find a workout', 'faq:how-do-i-find-a-workout', 3],
  ['AI beatdown builder', 'page:beatdown-builder', 3],
  ['printable flyer', 'page:flyer', 3],
  ['what is the circle of trust', 'faq:what-is-the-circle-of-trust', 3],
  ['what is a coupon', 'faq:what-is-a-coupon', 3],
];

for (const [query, expectedId, within] of GOLDEN) {
  test(`retrieval: "${query}" finds ${expectedId} in the top ${within}`, () => {
    const hits = searchIndex(getStaticIndex(), query, { limit: within });
    assert.ok(
      hits.some((h) => h.id === expectedId),
      `got ${hits.map((h) => h.id).join(', ') || 'nothing'}`,
    );
  });
}

test('an off-topic question does not come back with confident F3 hits', () => {
  const hits = searchIndex(getStaticIndex(), "what's the best pizza place", { limit: 5 });
  assert.ok(hits.every((h) => !/merkin|six|balls/i.test(h.title)), hits.map((h) => h.title).join(', '));
});

test('building the index is fast enough to do once per server instance', () => {
  const t = Date.now();
  getStaticIndex();
  assert.ok(Date.now() - t < 2_000);
});
