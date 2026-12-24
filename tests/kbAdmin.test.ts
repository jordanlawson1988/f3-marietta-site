import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KB_READ_ONLY_MESSAGE, isKbWritable } from '../src/lib/search/rebuildVectorIndex';

test('the knowledge base is writable only in local development', () => {
  const env = { ...process.env };
  try {
    delete process.env.VERCEL;
    (process.env as Record<string, string>).NODE_ENV = 'development';
    assert.equal(isKbWritable(), true);
    process.env.VERCEL = '1';
    assert.equal(isKbWritable(), false);
    delete process.env.VERCEL;
    (process.env as Record<string, string>).NODE_ENV = 'production';
    assert.equal(isKbWritable(), false);
  } finally {
    process.env = env;
  }
});

test('on the live site a save is refused with a reason, before anything touches the disk', () => {
  const route = readFileSync('src/app/api/admin/kb/file/route.ts', 'utf8');
  const put = route.slice(route.indexOf('export async function PUT'));
  assert.ok(put.indexOf('isKbWritable()') > -1 && put.indexOf('isKbWritable()') < put.indexOf('writeFileSync'));
  assert.match(put, /status: 409/);
  assert.match(KB_READ_ONLY_MESSAGE, /data\/content/);
});

test('the admin page shows the server reason and the read-only notice', () => {
  const page = readFileSync('src/app/admin/kb/page.tsx', 'utf8');
  assert.match(page, /body\.message/);
  assert.match(page, /data\.writable/);
  const files = readFileSync('src/app/api/admin/kb/files/route.ts', 'utf8');
  assert.match(files, /writable: isKbWritable\(\)/);
});

test('new entries start empty, not with placeholder text the search would serve', () => {
  const page = readFileSync('src/app/admin/kb/page.tsx', 'utf8');
  assert.doesNotMatch(page, /TBD/);
});
