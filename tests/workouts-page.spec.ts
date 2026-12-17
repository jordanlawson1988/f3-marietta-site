import { test, expect } from "@playwright/test";

/**
 * /workouts lists one card per schedule row (AO x day).
 *
 *   1. The header kicker used to be hardcoded ("Saturdays start at 06:00")
 *      and drifted from the schedule. It is now built from the same rows as
 *      the cards, so every time it names has to be on a card.
 *   2. Every card used to get id="ao-<slug>", so an AO that meets twice a
 *      week put the same id on two cards. Ids are now per AO and day.
 *
 * Nothing here names an AO or a time: the schedule lives in the database.
 */

const TIME = String.raw`\d{1,2}:\d{2}[ap]m`;
const KICKER_WEEKDAYS = new RegExp(`Weekdays kick off at (${TIME})`);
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
});
