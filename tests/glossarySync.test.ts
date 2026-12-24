import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CODEX_EXICON_CSV_URL,
  CODEX_LEXICON_CSV_URL,
  codexHash,
  glossaryDeployDecision,
  syncGlossary,
} from '../src/lib/glossary/syncGlossary';
import { CODEX_SOURCE_SHA256 } from '../data/f3Glossary';

const LEX = 'Title,Text\nAO,Area of Operations.\nGloom,The dark early morning.\n';
const EX = 'Title,Tags,Text\nBurpee,Full Body,"Burpee Squat, plank, merkin, jump. Full Body"\n';
const fetchCsv = async (url: string) => (url === CODEX_LEXICON_CSV_URL ? LEX : url === CODEX_EXICON_CSV_URL ? EX : '');

function tempFile(content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glossary-'));
  const file = path.join(dir, 'f3Glossary.ts');
  fs.writeFileSync(file, content);
  return file;
}

test('the Codex hash changes with the Codex and only with it', () => {
  assert.equal(codexHash(LEX, EX), codexHash(LEX, EX));
  assert.notEqual(codexHash(LEX, EX), codexHash(`${LEX}Q,The leader.\n`, EX));
  assert.match(codexHash(LEX, EX), /^[0-9a-f]{64}$/);
});

test('a sync writes the merged glossary and the hash of the Codex it used', async () => {
  const out = tempFile('old');
  const result = await syncGlossary({ fetchCsv, outputFile: out, log: () => {} });
  assert.equal(result.status, 'written');
  const written = fs.readFileSync(out, 'utf8');
  assert.match(written, new RegExp(`export const CODEX_SOURCE_SHA256 = "${codexHash(LEX, EX)}";`));
  assert.match(written, /"term": "Gloom"/);
  assert.match(written, /"term": "Burpee"/);
  // Local overrides still merge in: the repo's merkin.md is an Exicon override.
  assert.match(written, /"term": "Merkin"/);
});

test('when the Codex cannot be fetched, the existing glossary is kept, not shrunk to local entries', async () => {
  const out = tempFile('EXISTING GLOSSARY');
  const result = await syncGlossary({
    fetchCsv: async () => {
      throw new Error('GitHub is down');
    },
    outputFile: out,
    log: () => {},
  });
  assert.equal(result.status, 'kept_existing');
  assert.equal(fs.readFileSync(out, 'utf8'), 'EXISTING GLOSSARY');
});

test('the weekly cron deploys only when the Codex changed (or when forced)', () => {
  assert.equal(glossaryDeployDecision('abc', 'abc', false), 'skip');
  assert.equal(glossaryDeployDecision('abc', 'def', false), 'deploy');
  assert.equal(glossaryDeployDecision('abc', 'abc', true), 'deploy');
  assert.equal(glossaryDeployDecision(null, 'abc', false), 'deploy');
});

test('the committed glossary records the Codex hash it was built from', () => {
  assert.match(CODEX_SOURCE_SHA256, /^[0-9a-f]{64}$/);
});

test('one generator writes f3Glossary.ts: the admin reindex and the npm scripts use it', () => {
  assert.equal(fs.existsSync('scripts/regenerateGlossary.ts'), false);
  assert.match(fs.readFileSync('src/lib/search/rebuildVectorIndex.ts', 'utf8'), /syncGlossary\(/);
  assert.match(fs.readFileSync('scripts/syncGlossary.ts', 'utf8'), /syncGlossary\(/);
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.equal(pkg.scripts['regenerate-glossary'], pkg.scripts['sync-glossary']);
});

test('the weekly glossary cron compares Codex hashes before it triggers a build', () => {
  const route = fs.readFileSync('src/app/api/cron/sync-glossary/route.ts', 'utf8');
  assert.match(route, /glossaryDeployDecision\(CODEX_SOURCE_SHA256/);
  assert.ok(route.indexOf('glossaryDeployDecision(') < route.indexOf('fetch(hookUrl'), 'decides before calling the deploy hook');
});
