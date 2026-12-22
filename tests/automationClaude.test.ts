import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCaption, generateNewsletter, ClaudeStopError, type ClaudeClient, type ClaudeRequest } from '../src/lib/claude';
import { CLAUDE_TASKS } from '../src/lib/constants/aiModels';
import { buildUserPrompt } from '../src/lib/prompts/instagram-caption';
import type { F3Event } from '../src/types/f3Event';

function fakeClient(reply: unknown, stop_reason = 'end_turn') {
  const requests: ClaudeRequest[] = [];
  const client = {
    beta: { messages: { create: async (p: ClaudeRequest) => {
      requests.push(p);
      return {
        model: p.model, stop_reason, usage: {},
        // Current models think first, so the answer is not the first block.
        content: [{ type: 'thinking', thinking: '', signature: '' }, { type: 'text', text: JSON.stringify(reply) }],
      };
    } } },
  } as unknown as ClaudeClient;
  return { client, requests };
}

const caption = { caption: 'c', story_text: 's', hashtags: ['F3'], alt_text: 'a' };
const newsletter = { title: 't', body_markdown: 'm', body_slack_mrkdwn: 's' };

test('no task points at a retired Claude 4 model', () => {
  for (const [name, task] of Object.entries(CLAUDE_TASKS)) {
    assert.doesNotMatch(task.model, /claude-(sonnet|opus)-4-\d{8}/, name);
  }
  assert.ok('caption' in CLAUDE_TASKS && 'newsletter' in CLAUDE_TASKS);
});

test('caption: reads the answer past the thinking block and constrains it to the schema', async () => {
  const { client, requests } = fakeClient(caption);
  assert.deepEqual(await generateCaption('sys', 'user', client), caption);
  assert.equal(requests[0].model, CLAUDE_TASKS.caption.model);
  assert.equal(requests[0].output_config?.format?.type, 'json_schema');
});

test('newsletter: reads the answer past the thinking block', async () => {
  const { client, requests } = fakeClient(newsletter);
  assert.deepEqual(await generateNewsletter('sys', 'user', client), newsletter);
  assert.equal(requests[0].model, CLAUDE_TASKS.newsletter.model);
});

test('newsletter: a truncated reply is an error, never a half-written draft', async () => {
  const { client } = fakeClient(newsletter, 'max_tokens');
  await assert.rejects(generateNewsletter('sys', 'user', client), ClaudeStopError);
});

test('caption prompt: a Date from the driver is written as a plain day', () => {
  const event = { event_date: new Date('2026-12-22T00:00:00Z'), ao_display_name: 'Kenmo' } as unknown as F3Event;
  assert.match(buildUserPrompt(event), /^Date: 2026-12-22$/m);
});
