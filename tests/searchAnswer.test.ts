import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditStructuredOutputSchema, forbiddenRequestKeys, validate } from './helpers/jsonSchemaSubset';
import {
  MAX_ANSWER_SOURCES,
  buildSearchAnswerRequest,
  directAnswer,
  parseSearchAnswer,
  searchAnswerSchema,
} from '../src/lib/search/answer';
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
  assert.deepEqual(req.output_config?.format, { type: 'json_schema', schema: searchAnswerSchema(['S1', 'S2']) });
});

test('with nothing found, the request says so and the schema still fits', () => {
  const req = buildSearchAnswerRequest({ query: 'q', docs: [], persona: '', today: TODAY });
  assert.match(req.messages[0].content as string, /No knowledge base results matched/);
  assert.deepEqual(auditStructuredOutputSchema(searchAnswerSchema([])), []);
});

test('sources are capped and long text is cut', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ ...DOC_A, id: `faq:${i}`, text: 'y'.repeat(5_000) }));
  const user = buildSearchAnswerRequest({ query: 'q', docs: many, persona: '', today: TODAY }).messages[0].content as string;
  assert.equal((user.match(/^\[S\d+\]/gm) ?? []).length, MAX_ANSWER_SOURCES);
  assert.ok(user.length < MAX_ANSWER_SOURCES * 1_700);
});

test('the answer schema allows only the ids that were sent', () => {
  const schema = searchAnswerSchema(['S1', 'S2']);
  assert.deepEqual(auditStructuredOutputSchema(schema), []);
  assert.deepEqual(validate(schema, { answer: 'Free.', basis: 'knowledge', sources: ['S1'] }), []);
  assert.notDeepEqual(validate(schema, { answer: 'Free.', basis: 'knowledge', sources: ['S9'] }), []);
  assert.notDeepEqual(validate(schema, { answer: 'Free.', basis: 'guess', sources: [] }), []);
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
  assert.deepEqual(directAnswer(hit({ exact: true }), merkin), {
    answer: 'Merkin: The F3 term for a push-up.',
    basis: 'knowledge',
    sourceIds: ['exicon:merkin'],
  });
  assert.equal(directAnswer(hit({ exact: true }), DOC_A)?.answer, 'Nothing. Always free.');
  assert.equal(directAnswer(hit({}), merkin), null);
  assert.equal(directAnswer(hit({ exact: true, kind: 'workout' }), DOC_B), null);
});
