import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageHeader } from '../src/components/ui/brand/PageHeader';

const render = (variant: 'ink' | 'bone') =>
  renderToStaticMarkup(createElement(PageHeader, { variant, eyebrow: 'WHEN', title: 'T' }));
const eyebrowClasses = (html: string) => /<span class="([^"]*uppercase[^"]*)"[^>]*>(?:<span[^>]*><\/span>)?WHEN/.exec(html)?.[1].split(' ') ?? [];

// steel on ink is about 3.4:1, under the 4.5:1 AA minimum for 11px text.
test('dark page headers use the light steel eyebrow', () => {
  assert.ok(eyebrowClasses(render('ink')).includes('text-steel-light'));
});
test('light page headers keep the steel eyebrow', () => {
  assert.ok(eyebrowClasses(render('bone')).includes('text-steel'));
});
