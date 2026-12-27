import { test, expect } from '@playwright/test';

/**
 * The home-page "Ask F3 Marietta" search. CI has no Anthropic key, so the AI
 * path is mocked; the exact-term answer and the results come from the real
 * knowledge base.
 */
const askBox = (page: import('@playwright/test').Page) =>
  page.getByRole('searchbox', { name: /Ask a question about F3 Marietta/i });

test.describe('Home page search', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.locator('#ask').scrollIntoViewIfNeeded();
  });

  test('sits under the hero with a labeled search box and example questions', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /Got a question\?/i })).toBeVisible();
    await expect(askBox(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'What is a Merkin?' })).toBeVisible();
    await expect(page.locator('#ask').getByRole('button', { name: /^Ask/ })).toBeDisabled();
  });

  // The answer belongs where the question was asked: straight under the
  // search box, with the example questions and the note pushed below it.
  for (const width of [390, 1280]) {
    test(`the answer shows right under the search box, above the examples (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.route('**/api/search/answer', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ answer: 'F3 started in Charlotte in 2011.', basis: 'general', sources: [], model: 'claude-sonnet-5-6' }),
        }),
      );
      const ask = page.locator('#ask');
      const form = ask.getByRole('search');
      // The first example: on a phone the others wrap onto the rows below it.
      const example = ask.getByRole('button', { name: 'What should I bring to my first workout?' });
      const bottom = async (l: import('@playwright/test').Locator) => {
        const box = (await l.boundingBox())!;
        return box.y + box.height;
      };
      const top = async (l: import('@playwright/test').Locator) => (await l.boundingBox())!.y;

      // Before a question, the examples are what sits under the search box.
      expect((await top(example)) - (await bottom(form))).toBeLessThan(40);

      await askBox(page).fill('When did F3 start?');
      await ask.getByRole('button', { name: /^Ask/ }).click();
      const answer = page.getByTestId('ask-answer');
      await expect(answer).toBeVisible();

      const gap = (await top(answer)) - (await bottom(form));
      expect(gap, 'nothing sits between the search box and the answer').toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(40);
      const results = page.getByTestId('ask-results');
      expect(await top(example), 'examples come after the answer and the results').toBeGreaterThan(await bottom(results));
      expect(await top(page.getByTestId('ask-note'))).toBeGreaterThan(await bottom(results));
    });
  }

  test('an exact term is answered from the glossary, with results that link to it', async ({ page }) => {
    await page.getByRole('button', { name: 'What is a Merkin?' }).click();
    const answer = page.getByTestId('ask-answer');
    await expect(answer).toBeVisible({ timeout: 20_000 });
    await expect(answer).toHaveAttribute('data-basis', 'knowledge');
    await expect(answer).toContainText('push-up');
    await expect(answer).toContainText('From the F3 Marietta knowledge base');
    await expect(page.locator('a[data-testid="ask-hit"][href="/glossary#merkin"]')).toBeVisible();
  });

  test('a general answer is labeled as such, and results still show', async ({ page }) => {
    await page.route('**/api/search/answer', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ answer: 'F3 started in Charlotte in 2011.', basis: 'general', sources: [], model: 'claude-sonnet-5-6' }),
      }),
    );
    await askBox(page).fill('When did F3 start?');
    await page.locator('#ask').getByRole('button', { name: /^Ask/ }).click();
    const answer = page.getByTestId('ask-answer');
    await expect(answer).toContainText('General F3 guidance');
    await expect(answer).toContainText('AI answer by Claude');
  });

  test('an FAQ entry the answer cites leads the results, even when keyword search did not find it', async ({ page }) => {
    // The real search for this wording returns glossary noise; the answer
    // (mocked here, as CI has no model) rests on the FAQ entry.
    const cited = {
      id: 'faq:zz-not-a-keyword-hit',
      kind: 'faq',
      title: 'Is F3 for women too?',
      snippet: 'F3 is for men. FiA is the sister organization.',
      url: '/faq#is-f3-for-women-too',
      score: 0,
    };
    await page.route('**/api/search/answer', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ answer: 'F3 is for men; FiA is for women.', basis: 'knowledge', sources: [cited], model: 'claude-sonnet-5-6' }),
      }),
    );
    await askBox(page).fill('zebra giraffe question');
    await page.locator('#ask').getByRole('button', { name: /^Ask/ }).click();
    await expect(page.getByTestId('ask-answer')).toHaveAttribute('data-basis', 'knowledge');
    const first = page.getByTestId('ask-hit').first();
    await expect(first).toHaveAttribute('href', '/faq#is-f3-for-women-too');
    await expect(first).toContainText('Cited');
  });

  test('when the AI answer is unavailable, the knowledge base results remain', async ({ page }) => {
    await page.route('**/api/search/answer', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"ai_unavailable"}' }),
    );
    await askBox(page).fill('What should I wear?');
    await page.locator('#ask').getByRole('button', { name: /^Ask/ }).click();
    await expect(page.getByTestId('ask-answer-error')).toContainText(/isn.t available right now/);
    await expect(page.locator('a[data-testid="ask-hit"][href="/faq#what-should-i-wear"]')).toBeVisible();
  });

  test('an off-topic answer hides the unrelated results', async ({ page }) => {
    await page.route('**/api/search/answer', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ answer: 'We stick to F3.', basis: 'off_topic', sources: [], model: 'claude-sonnet-5-6' }),
      }),
    );
    await askBox(page).fill('Best pizza in Marietta?');
    await page.locator('#ask').getByRole('button', { name: /^Ask/ }).click();
    await expect(page.getByTestId('ask-answer')).toHaveAttribute('data-basis', 'off_topic');
    await expect(page.getByTestId('ask-hit-list')).toHaveCount(0);
  });

  test('an FAQ result opens that answer on the FAQ page', async ({ page }) => {
    await page.route('**/api/search/answer', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"ai_unavailable"}' }),
    );
    await askBox(page).fill('What should I wear?');
    await page.locator('#ask').getByRole('button', { name: /^Ask/ }).click();
    await page.locator('a[data-testid="ask-hit"][href="/faq#what-should-i-wear"]').click();
    await expect(page).toHaveURL(/\/faq#what-should-i-wear$/);
    await expect(page.locator('#what-should-i-wear button')).toHaveAttribute('aria-expanded', 'true');
  });
});
