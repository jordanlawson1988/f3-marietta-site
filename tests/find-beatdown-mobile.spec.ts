import { test, expect, devices } from "@playwright/test";

/**
 * "Find Your Beatdown" home section had two mobile defects:
 *   1. The kicker hardcoded "07:00 on Saturdays" — but the data has no
 *      07:00 workouts (Saturdays run 06:00 / 06:30). It now derives times
 *      from the schedule, so the test asserts no stale "07:00" string.
 *   2. The card grid used minmax(320px, 1fr). On 320–375px viewports
 *      (iPhone SE / 12 Mini) the grid container was narrower than 320px,
 *      so each card overflowed horizontally and the right edge of every
 *      card (status chip + Directions link) was clipped behind
 *      body { overflow-x: hidden }. Now uses minmax(260px, 1fr) so
 *      cards fit cleanly even on the smallest current iPhone.
 *
 * The schedule lives in the database and changes (Saturdays were 6:00am at
 * Marietta Square when this was written; that AO is now Germantown at
 * 5:30am). So nothing here names an AO or a time: the specs read the times
 * back out of the kicker and check them against the cards.
 */

const TIME = String.raw`\d{1,2}:\d{2}[ap]m`;
// buildKicker() output: "Weekdays kick off at 5:30am, Saturdays at 5:30am."
// A day group with more than one start time prints a range, "6:00am–6:30am";
// the capture is the earliest.
const KICKER_WEEKDAYS = new RegExp(`Weekdays kick off at (${TIME})`);
const KICKER_SATURDAYS = new RegExp(`Saturdays at (${TIME})`);

const PHONES = ["iPhone SE", "iPhone 14"] as const;

for (const phoneName of PHONES) {
  test(`Find Your Beatdown on ${phoneName}: kicker copy reflects real workout times`, async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ ...devices[phoneName] });
    const page = await ctx.newPage();
    await page.goto("/");
    const section = page.locator("section#workouts");
    await expect(section).toBeAttached();
    // Pull the SectionHead kicker — the eyebrow + heading siblings live
    // inside a div under the heading. The simplest robust read is the
    // full text content of the section header area before the filter row.
    const headBlock = section.locator(":scope > div > :first-child");
    const kicker = (await headBlock.textContent()) ?? "";
    // Used to be hardcoded ("07:00 on Saturdays") and drifted from the data.
    // The derived copy has this exact shape, in the cards' 12-hour format.
    expect(kicker).toMatch(KICKER_WEEKDAYS);
    expect(kicker).toMatch(KICKER_SATURDAYS);
    await ctx.close();
  });

  test(`Find Your Beatdown on ${phoneName}: cards do not overflow horizontally`, async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ ...devices[phoneName] });
    const page = await ctx.newPage();
    await page.goto("/");
    const section = page.locator("section#workouts");
    await section.scrollIntoViewIfNeeded();
    // Do NOT bypass ScrollReveal — the original version of this test forced
    // opacity:1 via addStyleTag and silently masked a real production bug
    // where IntersectionObserver never fired (threshold higher than the max
    // possible intersection ratio for a tall element on a small viewport).
    // Wait for the FIRST article card to actually paint (opacity > 0.5)
    // — this is the real-world signal that the cards are visible.
    await page.waitForFunction(
      () => {
        const card = document.querySelector("section#workouts article");
        if (!card) return false;
        return Number(getComputedStyle(card).opacity) > 0.5;
      },
      undefined,
      { timeout: 5000 },
    );

    const stats = await page.evaluate(() => {
      const sec = document.querySelector("section#workouts")!;
      const cards = sec.querySelectorAll("article");
      const grids = Array.from(sec.querySelectorAll<HTMLElement>(".grid"));
      const cardGrid = grids.find((g) => g.querySelector("article"));
      if (!cardGrid || cards.length === 0) return null;
      return {
        gridWidth: cardGrid.getBoundingClientRect().width,
        firstCardWidth: cards[0].getBoundingClientRect().width,
        cardCount: cards.length,
      };
    });
    expect(stats, "section did not render any cards").not.toBeNull();
    expect(stats!.cardCount).toBeGreaterThan(0);
    // No overflow: a card's painted width must fit inside its grid container.
    expect(stats!.firstCardWidth).toBeLessThanOrEqual(stats!.gridWidth + 1);
    await ctx.close();
  });

  test(`Find Your Beatdown on ${phoneName}: Sat filter shows Saturday cards at the kicker's start time`, async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ ...devices[phoneName] });
    const page = await ctx.newPage();
    await page.goto("/");
    const section = page.locator("section#workouts");
    const kicker =
      (await section.locator(":scope > div > :first-child").textContent()) ?? "";
    const satStart = kicker.match(KICKER_SATURDAYS)?.[1];
    expect(satStart, "kicker should name a Saturday start time").toBeTruthy();

    await section.scrollIntoViewIfNeeded();
    await page.click('section#workouts button:has-text("Sat")');
    const cards = section.locator("article");
    await expect(cards.first()).toBeVisible();
    // Only Saturday cards are left once the filter applies...
    await expect(cards.filter({ hasNotText: "SAT" })).toHaveCount(0);
    // ...and the time the kicker promises is on one of them.
    await expect(cards.filter({ hasText: satStart! }).first()).toBeVisible();
    await ctx.close();
  });

  test(`/workouts page on ${phoneName}: cards visible (ScrollReveal regression guard)`, async ({
    browser,
  }) => {
    // Production regression Apr 26: the WorkoutsFilter wrapper on /workouts
    // is ~7700px tall on phone widths. With the old threshold:0.12 the
    // IntersectionObserver could never fire (max possible ratio = viewport
    // height / element height ≈ 0.086 < 0.12) and every card stayed at
    // opacity:0. User saw kicker + endless empty bone. This test asserts
    // the cards become visibly opaque on a real phone viewport WITHOUT
    // bypassing ScrollReveal.
    const ctx = await browser.newContext({ ...devices[phoneName] });
    const page = await ctx.newPage();
    await page.goto("/workouts");
    // Scroll the first article into view — same gesture a real user makes
    // when they reach the workouts list. This guarantees the wrapping
    // ScrollReveal element overlaps the viewport.
    await page.locator("article").first().scrollIntoViewIfNeeded();
    // Wait for the card to actually become visible (opacity > 0.5).
    await page.waitForFunction(
      () => {
        const card = document.querySelector("article");
        if (!card) return false;
        return Number(getComputedStyle(card).opacity) > 0.5;
      },
      undefined,
      { timeout: 5000 },
    );
    const firstCard = page.locator("article").first();
    await expect(firstCard).toBeVisible();
    const opacity = await firstCard.evaluate((el) => getComputedStyle(el).opacity);
    expect(Number(opacity)).toBeGreaterThan(0.5);
    await ctx.close();
  });
}
