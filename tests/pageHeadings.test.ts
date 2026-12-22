import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Screen readers and search engines need one h1 per page. SectionHead is an h2
// unless told otherwise, so a page led by it must pass as="h1".
test('every page led by a SectionHead renders it as the h1', () => {
  const pages = readdirSync('src/app', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('page.tsx'));
  const missing = pages.filter((f) => {
    const src = readFileSync(join('src/app', f), 'utf8');
    return src.includes('<SectionHead') && !/<h1|<PageHeader|<HomeHero|as="h1"/.test(src);
  });
  assert.deepEqual(missing, []);
});
