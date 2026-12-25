import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditStructuredOutputSchema, forbiddenRequestKeys, validate } from './helpers/jsonSchemaSubset';
import {
  MAX_ANSWER_SOURCES,
  buildSearchAnswerRequest,
  directAnswer,
  faqPromptBlock,
  parseSearchAnswer,
  searchAnswerSchema,
} from '../src/lib/search/answer';
import { getFaqDocs } from '../src/lib/search/staticCorpus';
import { CLAUDE_SONNET_MODEL, CLAUDE_TASKS } from '../src/lib/constants/aiModels';
import type { SearchDoc, SearchHit } from '../src/lib/search/types';

const DOC_A: SearchDoc = { id: 'faq:how-much-does-it-cost', kind: 'faq', title: 'How much does it cost?', text: 'Nothing. Always free.', url: '/faq#how-much-does-it-cost' };
const DOC_B: SearchDoc = { id: 'workout:ao-germantown-sat', kind: 'workout', title: 'Germantown · Saturday 5:30am', text: 'Running, Laurel Park.', url: '/workouts#ao-germantown-sat' };
const TODAY = 'Thursday, December 24, 2026';

test('site search answers on claude-sonnet-5-6 at low effort', () => {
  assert.equal(CLAUDE_TASKS.siteSearch.model, CLAUDE_SONNET_MODEL);
  assert.equal(CLAUDE_SONNET_MODEL, 'claude-sonnet-5-6');
  assert.equal(CLAUDE_TASKS.siteSearch.effort, 'low');
});

test('the request: cached rules first, then sources and the question in the user turn', () => {
  const req = buildSearchAnswerRequest({ query: 'Is it free?', docs: [DOC_A, DOC_B], persona: 'PERSONA', today: TODAY });
  assert.equal(req.model, 'claude-sonnet-5-6');
  assert.deepEqual(forbiddenRequestKeys(req as unknown as Record<string, unknown>), []);
  const system = req.system as { text: string; cache_control?: unknown }[];
  assert.equal(system.length, 1);
  assert.ok(system[0].cache_control, 'the stable prefix is cached');
  assert.match(system[0].text, /PERSONA/);
  assert.doesNotMatch(system[0].text, /Is it free\?/, 'the question never goes in the system prompt');

  const user = req.messages[0].content as string;
  assert.match(user, /\[S1\] FAQ: How much does it cost\? \(\/faq#how-much-does-it-cost\)\nNothing\. Always free\./);
  assert.match(user, /\[S2\] Workout: Germantown/);
  assert.match(user, new RegExp(TODAY));
  assert.ok(user.trimEnd().endsWith('Question: Is it free?'), 'the question comes last');
  assert.deepEqual(req.output_config?.format, { type: 'json_schema', schema: searchAnswerSchema(0) });
});

test('with nothing found, the request says so and the schema still fits', () => {
  const req = buildSearchAnswerRequest({ query: 'q', docs: [], persona: '', today: TODAY });
  assert.match(req.messages[0].content as string, /No knowledge base results matched/);
  assert.deepEqual(auditStructuredOutputSchema(searchAnswerSchema(0)), []);
});

test('sources are capped and long text is cut', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ ...DOC_A, id: `faq:${i}`, text: 'y'.repeat(5_000) }));
  const user = buildSearchAnswerRequest({ query: 'q', docs: many, persona: '', today: TODAY }).messages[0].content as string;
  assert.equal((user.match(/^\[S\d+\]/gm) ?? []).length, MAX_ANSWER_SOURCES);
  assert.ok(user.length < MAX_ANSWER_SOURCES * 1_700);
});

test('the answer schema allows result ids and FAQ ids, and nothing else', () => {
  const schema = searchAnswerSchema(2);
  assert.deepEqual(auditStructuredOutputSchema(schema), []);
  assert.deepEqual(validate(schema, { answer: 'Free.', basis: 'knowledge', sources: ['S1', 'F2'] }), []);
  assert.deepEqual(validate(schema, { answer: 'Free.', basis: 'knowledge', sources: [`S${MAX_ANSWER_SOURCES}`] }), []);
  assert.notDeepEqual(validate(schema, { answer: 'Free.', basis: 'knowledge', sources: [`S${MAX_ANSWER_SOURCES + 1}`] }), []);
  assert.notDeepEqual(validate(schema, { answer: 'Free.', basis: 'knowledge', sources: ['F3'] }), []);
  assert.notDeepEqual(validate(schema, { answer: 'Free.', basis: 'guess', sources: [] }), []);
});

test('the schema does not depend on how many results a question found', () => {
  // The output schema is part of what the API caches with the prompt. When it
  // listed only the ids sent, a question with three results could not reuse
  // the cache a question with eight had written (seen in the usage log: a
  // second cache write a minute after the first).
  const one = buildSearchAnswerRequest({ query: 'q', docs: [DOC_A], persona: 'P', today: TODAY, faq: [DOC_A] });
  const eight = buildSearchAnswerRequest({ query: 'q', docs: Array.from({ length: 8 }, () => DOC_B), persona: 'P', today: TODAY, faq: [DOC_A] });
  const none = buildSearchAnswerRequest({ query: 'q', docs: [], persona: 'P', today: TODAY, faq: [DOC_A] });
  assert.deepEqual(one.output_config?.format, eight.output_config?.format);
  assert.deepEqual(one.output_config?.format, none.output_config?.format);
});

test('an id the schema allows but that was not sent is dropped', () => {
  const parsed = parseSearchAnswer('{"answer":"x","basis":"knowledge","sources":["S5","S1"]}', [DOC_A]);
  assert.deepEqual(parsed.sourceIds, ['faq:how-much-does-it-cost']);
  assert.equal(parseSearchAnswer('{"answer":"x","basis":"knowledge","sources":["S5"]}', [DOC_A]).basis, 'general');
});

test('parseSearchAnswer maps cited ids back to documents', () => {
  const parsed = parseSearchAnswer('{"answer":" Free. ","basis":"knowledge","sources":["S2","S1","S1"]}', [DOC_A, DOC_B]);
  assert.equal(parsed.answer, 'Free.');
  assert.equal(parsed.basis, 'knowledge');
  assert.deepEqual(parsed.sourceIds, ['workout:ao-germantown-sat', 'faq:how-much-does-it-cost']);
});

test('a "knowledge" answer that cites nothing is labeled general; bad JSON throws', () => {
  assert.equal(parseSearchAnswer('{"answer":"x","basis":"knowledge","sources":[]}', [DOC_A]).basis, 'general');
  assert.throws(() => parseSearchAnswer('{"answer":"","basis":"general","sources":[]}', []), /answer/);
  assert.throws(() => parseSearchAnswer('{"answer":"x","basis":"maybe","sources":[]}', []), /basis/);
  assert.throws(() => parseSearchAnswer('{"answer": "cut', []));
});

const hit = (over: Partial<SearchHit>): SearchHit => ({ id: 'exicon:merkin', kind: 'exicon', title: 'Merkin', snippet: '', score: 1, ...over });

test('an exact glossary or FAQ match is answered from the knowledge base, without the model', () => {
  const merkin: SearchDoc = { id: 'exicon:merkin', kind: 'exicon', title: 'Merkin', text: 'The F3 term for a push-up.', url: '/glossary#merkin' };
  assert.deepEqual(directAnswer(hit({ exact: true }), merkin, 'What is a Merkin?'), {
    answer: 'Merkin: The F3 term for a push-up.',
    basis: 'knowledge',
    sourceIds: ['exicon:merkin'],
  });
  assert.equal(directAnswer(hit({ exact: true }), merkin, 'merkins')?.sourceIds[0], 'exicon:merkin');
  assert.equal(directAnswer(hit({ exact: true }), DOC_A, 'How much does it cost?')?.answer, 'Nothing. Always free.');
  assert.equal(directAnswer(hit({}), merkin, 'What is a Merkin?'), null);
  assert.equal(directAnswer(hit({ exact: true, kind: 'workout' }), DOC_B, 'Germantown'), null);
});

test('a real question is not answered with a glossary term that happens to share its one content word', () => {
  // Found by the live eval: "where do you meet" came back as the definition of "Meeting".
  const meeting: SearchDoc = { id: 'lexicon:meeting', kind: 'lexicon', title: 'Meeting', text: 'What F3 workouts are not.' };
  const competition: SearchDoc = { id: 'lexicon:competition', kind: 'lexicon', title: 'Competition', text: 'Iron sharpens iron.' };
  const cot: SearchDoc = { id: 'lexicon:circle-of-trust', kind: 'lexicon', title: 'Circle of Trust', text: 'The closing circle.' };
  assert.equal(directAnswer(hit({ exact: true, kind: 'lexicon' }), meeting, 'where do you meet'), null);
  assert.equal(directAnswer(hit({ exact: true, kind: 'lexicon' }), competition, 'is it a competition'), null);
  assert.ok(directAnswer(hit({ exact: true, kind: 'lexicon' }), meeting, 'meeting'));
  assert.ok(directAnswer(hit({ exact: true, kind: 'lexicon' }), cot, 'what is the circle of trust?'));
  assert.ok(directAnswer(hit({ exact: true, kind: 'lexicon' }), cot, 'tell me about the Circle of Trust'));
});

// --- the whole FAQ rides in the cached prompt -----------------------------

const FAQ_1: SearchDoc = { id: 'faq:can-i-bring-a-friend', kind: 'faq', title: 'Can I bring a friend?', text: 'Yes. Bring him.', url: '/faq#can-i-bring-a-friend' };
const FAQ_2: SearchDoc = { id: 'faq:is-f3-for-women-too', kind: 'faq', title: 'Is F3 for women too?', text: 'F3 is for men. FiA is the sister organization.', url: '/faq#is-f3-for-women-too' };

test('the FAQ block lists every entry with its own id', () => {
  const block = faqPromptBlock([FAQ_1, FAQ_2]);
  assert.match(block, /\[F1\] Can I bring a friend\?\nYes\. Bring him\./);
  assert.match(block, /\[F2\] Is F3 for women too\?\nF3 is for men\./);
  assert.equal(faqPromptBlock([]), '');
});

test('the request carries the FAQ in the cached system prompt and lets the answer cite it', () => {
  const req = buildSearchAnswerRequest({ query: 'are ladies allowed', docs: [DOC_B], persona: 'PERSONA', today: TODAY, faq: [FAQ_1, FAQ_2] });
  const system = req.system as { text: string; cache_control?: unknown }[];
  assert.equal(system.length, 1, 'one cached block: rules, persona and FAQ');
  assert.ok(system[0].cache_control);
  assert.match(system[0].text, /\[F2\] Is F3 for women too\?/);
  assert.doesNotMatch(system[0].text, /are ladies allowed/);
  assert.doesNotMatch(req.messages[0].content as string, /\[F\d+\]/, 'the FAQ is not repeated in the user turn');
  assert.deepEqual(req.output_config?.format, { type: 'json_schema', schema: searchAnswerSchema(2) });
});

test('the cached prompt is byte-identical from one question to the next', () => {
  const a = buildSearchAnswerRequest({ query: 'one', docs: [DOC_A], persona: 'P', today: TODAY, faq: [FAQ_1, FAQ_2] });
  const b = buildSearchAnswerRequest({ query: 'two', docs: [DOC_B, DOC_A], persona: 'P', today: 'Friday, December 25, 2026', faq: [FAQ_1, FAQ_2] });
  assert.equal((a.system as { text: string }[])[0].text, (b.system as { text: string }[])[0].text);
});

test('parseSearchAnswer maps FAQ ids to FAQ entries, alongside result ids', () => {
  const parsed = parseSearchAnswer('{"answer":"F3 is for men.","basis":"knowledge","sources":["F2","S1"]}', [DOC_B], [FAQ_1, FAQ_2]);
  assert.equal(parsed.basis, 'knowledge');
  assert.deepEqual(parsed.sourceIds, ['faq:is-f3-for-women-too', 'workout:ao-germantown-sat']);
});

test('an FAQ entry cited both ways counts once, and an id that was never sent is dropped', () => {
  const parsed = parseSearchAnswer('{"answer":"x","basis":"knowledge","sources":["S1","F1","F9"]}', [FAQ_1], [FAQ_1, FAQ_2]);
  assert.deepEqual(parsed.sourceIds, ['faq:can-i-bring-a-friend']);
});

test('the real FAQ: every entry is in the block, in a stable order, at a size worth caching', () => {
  const faq = getFaqDocs();
  assert.ok(faq.length >= 45, `only ${faq.length} FAQ entries`);
  assert.ok(faq.every((d) => d.kind === 'faq' && d.url?.startsWith('/faq#')));
  assert.deepEqual(faq.map((d) => d.id), [...faq.map((d) => d.id)].sort());
  const block = faqPromptBlock(faq);
  assert.equal((block.match(/^\[F\d+\]/gm) ?? []).length, faq.length);
  assert.ok(block.length < 30_000, `FAQ block is ${block.length} characters`);
});
