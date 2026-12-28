import { test, expect } from "@playwright/test";
import { paintBeforeReactRenders } from "./fixtures/earlyAnimationFrame";

/**
 * /workouts lists one card per AO, with every day that AO meets.
 *
 *   1. The header kicker used to be hardcoded ("Saturdays start at 06:00")
 *      and drifted from the schedule. It is now built from the same rows as
 *      the cards, so every time it names has to be on a card.
 *   2. A card per schedule row put the same id, name and address on two
 *      cards for an AO that meets twice a week. One card, one id.
 *   3. The nearby regions are most of the list and not what most visitors
 *      came for, so they stay shut until asked for.
 *
 * Nothing here names an AO or a time: the schedule lives in the database.
 */

const TIME = String.raw`\d{1,2}:\d{2}[ap]m`;
const KICKER_WEEKDAYS = new RegExp(`Weekdays start at (${TIME})`);
const KICKER_SATURDAYS = new RegExp(`Saturdays at (${TIME})`);

test.describe("/workouts page", () => {
  test("header kicker names start times that are on the cards", async ({ page }) => {
    await page.goto("/workouts");
    const kicker = (await page.locator("h1 ~ p").first().textContent()) ?? "";
    const weekdayStart = kicker.match(KICKER_WEEKDAYS)?.[1];
    const saturdayStart = kicker.match(KICKER_SATURDAYS)?.[1];
    expect(weekdayStart, `kicker should name a weekday start time: "${kicker}"`).toBeTruthy();
    expect(saturdayStart, `kicker should name a Saturday start time: "${kicker}"`).toBeTruthy();

    const cards = page.locator("article");
    await expect(cards.first()).toBeVisible();
    await expect(
      cards.filter({ hasNotText: "SAT" }).filter({ hasText: weekdayStart! }).first(),
    ).toBeVisible();
    await expect(
      cards.filter({ hasText: "SAT" }).filter({ hasText: saturdayStart! }).first(),
    ).toBeVisible();
  });

  test("no two elements share an id", async ({ page }) => {
    await page.goto("/workouts");
    await expect(page.locator("article").first()).toBeVisible();
    const duplicates = await page.evaluate(() => {
      const seen = new Map<string, number>();
      for (const el of Array.from(document.querySelectorAll("[id]"))) {
        seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
      }
      return Array.from(seen.entries())
        .filter(([, n]) => n > 1)
        .map(([id, n]) => `${id} x${n}`);
    });
    expect(duplicates).toEqual([]);
  });

  test("an AO is one card, however many days it meets", async ({ page }) => {
    await page.goto("/workouts");
    const home = page.locator('section[aria-labelledby="region-f3-marietta"]');
    const names = await home.locator("article h3").allTextContents();
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
  });

  test("nearby regions stay shut until asked for", async ({ page }) => {
    await page.goto("/workouts");
    const nearby = page.getByTestId("nearby-regions");
    await expect(nearby).toBeHidden();
    await page.getByRole("button", { name: /^Show \d+ nearby locations$/ }).click();
    await expect(nearby).toBeVisible();
    await expect(nearby.locator("article").first()).toBeVisible();
    await page.getByRole("button", { name: "Hide nearby regions" }).click();
    await expect(nearby).toBeHidden();
  });

  test("a search opens the nearby regions, since the answer may be there", async ({ page }) => {
    await page.goto("/workouts");
    const nearby = page.getByTestId("nearby-regions");
    const firstNearby = (await nearby.locator("article h3").first().textContent()) ?? "";
    test.skip(!firstNearby, "no nearby regions in this database");
    await page.getByRole("searchbox").fill(firstNearby);
    await expect(nearby).toBeVisible();
    await expect(nearby.locator("article h3").first()).toHaveText(firstNearby);
  });

  test("a link to a nearby card lands on it even when the browser paints before the nearby list has opened", async ({ page }) => {
    await page.goto("/workouts");
    const cards = page.getByTestId("nearby-regions").locator("article");
    test.skip((await cards.count()) === 0, "no nearby regions in this database");
    const id = await cards.last().getAttribute("id");
    // A fresh load, not a hash change on the page that is already open.
    await page.goto("about:blank");
    await paintBeforeReactRenders(page);
    await page.goto(`/workouts#${id}`);
    await expect(page.locator(`[id="${id}"]`)).toBeInViewport();
  });

  test("a search that only F3 Marietta answers shows no empty nearby heading", async ({ page }) => {
    await page.goto("/workouts");
    const home = page.locator('section[aria-labelledby="region-f3-marietta"]');
    const name = (await home.locator("article h3").first().textContent()) ?? "";
    await page.getByRole("searchbox").fill(name);
    await expect(home.locator("article h3").first()).toHaveText(name);
    const nearby = page.getByTestId("nearby-regions");
    if ((await nearby.locator("article").count()) === 0) await expect(nearby).toBeHidden();
  });
});
