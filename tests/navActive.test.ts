import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNavActive } from '../src/lib/navActive';

test('home is current on /, and on /index as Vercel names it during on-demand ISR', () => {
  assert.equal(isNavActive('/', '/'), true);
  assert.equal(isNavActive('/index', '/'), true);
});
test('home is not current on other pages', () => {
  assert.equal(isNavActive('/about', '/'), false);
});
test('a section is current on its own pages only', () => {
  assert.equal(isNavActive('/backblasts/abc', '/backblasts'), true);
  assert.equal(isNavActive('/index', '/backblasts'), false);
});
