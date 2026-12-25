import { test, expect, type Page } from '@playwright/test';
import { fixtureDraft } from './fixtures/beatdown';
import { BEATDOWN_MODEL_LABEL } from '../src/lib/constants/aiModels';

const INTEL = {
  ao_display_name: 'The Battlefield',
  confidence: 'strong',
  on_file: 41,
  knowledge_version: 37,
  knowledge_generated_at: '2026-08-20T07:02:00.000Z',
  source_event_count: 124,
  knowledge_stale: false,
  ao_intel: {
    top_exercises: ['Merkin', 'Squat'],
    common_formats: ['11s on the back hill'],
    voice_samples: ['The gloom delivered.'],
    crowd_pleasers: ['Route 66'],
    recent_trends: ['Coupon work up since June'],
  },
  usage: {
    scope: 'ao',
    scope_label: 'The Battlefield',
    requested_ao: 'The Battlefield',
    fell_back_to_region: false,
    backblasts: 26,
    entries: [
      { term: 'Merkin', used: 9, last_used: '2026-08-15' },
      { term: 'Squat', used: 7, last_used: '2026-08-15' },
    ],
    worth_a_try: [
      { term: 'Bear Crawl', description: 'Crawl forward on hands and feet.', basis: 'dormant' },
      { term: 'Dolly', description: 'Core work on your back.', basis: 'unseen' },
    ],
  },
  sources: [{ event_date: '2026-08-15', q_name: 'Hammer', title: '11s on the back hill' }],
};

const GENERATED = {
  title: fixtureDraft.title,
  sections: fixtureDraft.sections,
  generation_ms: 1234,
  model: BEATDOWN_MODEL_LABEL,
  knowledge_version: 37,
  intel: INTEL,
};

async function mockIntel(page: Page) {
  await page.route('**/api/beatdown/intel*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(INTEL) }),
  );
}

/** Below lg the rail is a shut drawer; open it when the toggle is present. */
async function openRail(page: Page) {
  const toggle = page.getByRole('button', { name: /· show$/i });
  // The toggle only appears once intel lands, so wait rather than sampling.
  await toggle.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  if (await toggle.isVisible().catch(() => false)) await toggle.click();
}

async function mockGenerate(page: Page) {
  await page.route('**/api/beatdown/generate', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(GENERATED) }),
  );
}

test.describe('AI Beatdown Builder', () => {
  test('renders the brief and the intel rail', async ({ page }) => {
    await mockIntel(page);
    await page.goto('/beatdown-builder');

    await expect(page.getByRole('heading', { name: 'Build a beatdown.', level: 1 })).toBeVisible();
    await expect(page.getByRole('group', { name: 'AO' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Archive intel' })).toBeVisible();
    await expect(page.getByRole('button', { name: /generate beatdown/i })).toBeVisible();
  });

  test('picker selections stick when clicked', async ({ page }) => {
    await mockIntel(page);
    await page.goto('/beatdown-builder');

    await page.getByRole('button', { name: 'Legs', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Legs', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Full Body', exact: true })).toHaveAttribute('aria-pressed', 'false');

    await page.getByRole('button', { name: 'Q-school', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Q-school', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'None', exact: true })).toHaveAttribute('aria-pressed', 'false');

    await page.getByRole('button', { name: 'Coupon', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Coupon', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Bodyweight', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Bodyweight', exact: true })).toHaveAttribute('aria-pressed', 'false');

    const famousSelect = page.getByLabel('Inspired by');
    await famousSelect.selectOption('dora-1-2-3');
    await expect(famousSelect).toHaveValue('dora-1-2-3');

    await page.getByLabel(/Q's Notes/).fill('Keep the six together.');
    await expect(page.getByLabel(/Q's Notes/)).toHaveValue('Keep the six together.');
  });

  test('the usage list shows what ran in the last 6 weeks, most used first, with worth-a-try below', async ({ page }) => {
    await mockIntel(page);
    await page.goto('/beatdown-builder');

    await openRail(page);
    const rail = page.getByRole('complementary', { name: 'Archive intel' });
    await expect(rail.getByText('Strong history')).toBeVisible();
    await expect(rail.getByText(/Exercise usage · last 6 weeks/)).toBeVisible();
    await expect(rail.getByText('The Battlefield · 26 backblasts')).toBeVisible();
    await expect(rail.getByText('9 of 26')).toBeVisible();
    await expect(rail.getByText('7 of 26')).toBeVisible();
    await expect(rail.getByText('Worth a try')).toBeVisible();
    await expect(rail.getByText('Bear Crawl')).toBeVisible();
    await expect(rail.getByText('Crawl forward on hands and feet.')).toBeVisible();
    // Informational only: no lock chips, no tap-to-release buttons.
    await expect(rail.getByText(/lock/i)).toHaveCount(0);
    await expect(rail.getByRole('button', { name: /Merkin/ })).toHaveCount(0);
  });

  test('an AO with a quiet window says the usage view fell back to region-wide', async ({ page }) => {
    await page.route('**/api/beatdown/intel*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...INTEL,
          usage: {
            ...INTEL.usage,
            scope: 'region',
            scope_label: 'Region-wide',
            fell_back_to_region: true,
          },
        }),
      }),
    );
    await page.goto('/beatdown-builder');
    await openRail(page);
    await expect(page.getByText(/No backblasts at The Battlefield in the last 6 weeks, so this is region-wide/)).toBeVisible();
  });

  test('the generate request carries no repeat-lock fields', async ({ page }) => {
    await mockIntel(page);

    let sent: Record<string, unknown> | undefined;
    await page.route('**/api/beatdown/generate', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(GENERATED),
      });
    });

    await page.goto('/beatdown-builder');
    await page.getByRole('button', { name: /generate beatdown/i }).click();
    await expect(page.getByRole('heading', { name: fixtureDraft.title, level: 2 })).toBeVisible();

    expect(sent).toBeDefined();
    expect(sent).not.toHaveProperty('released_terms');
  });

  test('renders the generated beatdown with its provenance', async ({ page }) => {
    await mockIntel(page);
    await mockGenerate(page);

    await page.goto('/beatdown-builder');
    await page.getByRole('button', { name: /generate beatdown/i }).click();

    await expect(page.getByRole('heading', { name: fixtureDraft.title, level: 2 })).toBeVisible();
    await expect(page.getByText('SSH')).toBeVisible();
    await expect(page.getByText('11s on the back hill').first()).toBeVisible();
    await expect(page.getByText(BEATDOWN_MODEL_LABEL)).toBeVisible();
    await expect(page.getByText('v37')).toBeVisible();
    await expect(page.getByRole('button', { name: /copy as slackblast/i })).toBeVisible();
  });

  // --- the draft arrives as a stream of lines (lib/beatdown/stream.ts) ----
  const STREAM = 'application/x-ndjson';
  const lines = (events: unknown[]) => events.map((e) => JSON.stringify(e)).join('\n') + '\n';
  const PARTIAL = { type: 'partial', draft: { title: fixtureDraft.title, cot: ['Count-o-rama.'] } };

  test('asks for the draft as a stream and shows the finished draft', async ({ page }) => {
    await mockIntel(page);
    let accept = '';
    await page.route('**/api/beatdown/generate', async (route) => {
      accept = route.request().headers()['accept'] ?? '';
      await route.fulfill({
        status: 200,
        contentType: STREAM,
        body: lines([{ type: 'intel', intel: INTEL }, PARTIAL, { type: 'done', payload: GENERATED }]),
      });
    });

    await page.goto('/beatdown-builder');
    await page.getByRole('button', { name: /generate beatdown/i }).click();

    await expect(page.getByRole('heading', { name: fixtureDraft.title, level: 2 })).toBeVisible();
    await expect(page.getByRole('button', { name: /copy as slackblast/i })).toBeVisible();
    await expect(page.getByTestId('draft-preview')).toHaveCount(0);
    expect(accept).toContain(STREAM);
  });

  test('a stream that reports a failure shows the message, not a half draft', async ({ page }) => {
    await mockIntel(page);
    await page.route('**/api/beatdown/generate', (route) =>
      route.fulfill({
        status: 200,
        contentType: STREAM,
        body: lines([PARTIAL, { type: 'error', message: 'Generation failed. Please try again.' }]),
      }),
    );

    await page.goto('/beatdown-builder');
    await page.getByRole('button', { name: /generate beatdown/i }).click();

    await expect(page.getByText('Generation failed. Please try again.')).toBeVisible();
    await expect(page.getByTestId('draft-preview')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /generate beatdown/i })).toBeVisible();
  });

  test('a stream that ends before the draft is finished says so', async ({ page }) => {
    await mockIntel(page);
    await page.route('**/api/beatdown/generate', (route) =>
      route.fulfill({ status: 200, contentType: STREAM, body: lines([PARTIAL]) }),
    );

    await page.goto('/beatdown-builder');
    await page.getByRole('button', { name: /generate beatdown/i }).click();

    await expect(page.getByText(/cut off before it finished/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /copy as slackblast/i })).toHaveCount(0);
  });

  test('a template fallback draft carries a visible notice', async ({ page }) => {
    await mockIntel(page);
    await page.route('**/api/beatdown/generate', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ...GENERATED,
          model: 'local-beatdown-template',
          fallback_reason: 'ai_model_unavailable',
        }),
      }),
    );

    await page.goto('/beatdown-builder');
    await page.getByRole('button', { name: /generate beatdown/i }).click();

    const notice = page.getByTestId('fallback-notice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('The AI model is unavailable right now');
    await expect(notice).toContainText('template draft built from the Exicon');
    await expect(notice).not.toContainText(/billing|credit/i);
  });

  test('an AI-written draft shows no fallback notice', async ({ page }) => {
    await mockIntel(page);
    await mockGenerate(page);

    await page.goto('/beatdown-builder');
    await page.getByRole('button', { name: /generate beatdown/i }).click();
    await expect(page.getByRole('heading', { name: fixtureDraft.title, level: 2 })).toBeVisible();
    await expect(page.getByTestId('fallback-notice')).toHaveCount(0);
  });

  test('a dead intel endpoint still lets the Q generate', async ({ page }) => {
    await page.route('**/api/beatdown/intel*', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'unavailable', message: 'Archive intel is temporarily unavailable.' }),
      }),
    );
    await mockGenerate(page);

    await page.goto('/beatdown-builder');
    await expect(page.getByText(/Archive intel is temporarily unavailable/)).toBeVisible();
    await page.getByRole('button', { name: /generate beatdown/i }).click();
    await expect(page.getByRole('heading', { name: fixtureDraft.title, level: 2 })).toBeVisible();
  });

  test('saved view renders by short_id', async ({ page }) => {
    await page.goto('/beatdown/zzzzzzzz');
    await expect(page).toHaveTitle(/not found|404/i);
  });

  // Regression: a sticky action bar floats over the warm-up / thang / COT cards. On
  // iOS Safari that layer is repainted wrongly when the soft keyboard opens during an
  // inline edit, leaving content from another scroll position painted over the page
  // (the "overlapping text" bug, confirmed on a phone 2026-06-17). The bar therefore
  // stays in normal flow after the last card, and never carries a backdrop-filter.
  test('mobile action bar stays in normal flow below the cards, never floating over them', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); // iPhone 12 logical viewport
    await mockIntel(page);
    await mockGenerate(page);

    await page.goto('/beatdown-builder');
    await page.getByRole('button', { name: /generate beatdown/i }).click();

    const bar = page.getByTestId('beatdown-action-bar');
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('button', { name: /copy as slackblast/i })).toBeVisible();

    const { position, backdropFilter, barTop, previousBottom } = await bar.evaluate((el) => {
      const s = getComputedStyle(el);
      const previous = el.previousElementSibling!.getBoundingClientRect();
      return {
        position: s.position,
        backdropFilter:
          s.backdropFilter || (s as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter || 'none',
        barTop: el.getBoundingClientRect().top + window.scrollY,
        previousBottom: previous.bottom + window.scrollY,
      };
    });

    expect(['static', 'relative']).toContain(position);
    expect(backdropFilter).toBe('none');
    // Document space: the bar starts at or after the end of the card above it.
    expect(barTop).toBeGreaterThanOrEqual(previousBottom - 1);
  });

  test('the intel rail collapses on a phone so the brief is reachable', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockIntel(page);
    await page.goto('/beatdown-builder');

    const toggle = page.getByRole('button', { name: /26 backblasts · 2 exercises · show/i });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(page.getByRole('button', { name: /hide the intel/i })).toHaveAttribute('aria-expanded', 'true');
  });
});

test.describe('The Ledger', () => {
  test('renders knowledge status, the usage table, and archive coverage', async ({ page }) => {
    await page.route('**/api/beatdown/intel*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(INTEL) }),
    );

    await page.goto('/beatdown-builder/ledger');

    await expect(page.getByRole('heading', { name: 'The Ledger', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Knowledge v37/ })).toBeVisible();
    await expect(page.getByText('Fresh', { exact: true })).toBeVisible();
    // Two tables on this page (usage, then "Worth a try"), so a bare
    // getByRole('table') is a strict-mode violation. Name the usage one.
    await expect(page.getByRole('table').filter({ hasText: 'Used in' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Merkin', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: '9 of 26' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Exercise Usage · last 6 weeks/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Worth a try' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Bear Crawl', exact: true })).toBeVisible();
    await expect(page.getByText('Archive coverage')).toBeVisible();
  });

  test('stale knowledge is reported as blind, not hidden', async ({ page }) => {
    await page.route('**/api/beatdown/intel*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...INTEL, knowledge_version: 34, knowledge_stale: true }),
      }),
    );

    await page.goto('/beatdown-builder/ledger');
    await expect(page.getByRole('heading', { name: /Knowledge v34/ })).toBeVisible();
    await expect(page.getByText('Blind', { exact: true })).toBeVisible();
    await expect(page.getByText(/generation has dropped it entirely/)).toBeVisible();
  });
});
