import { test, expect } from "@playwright/test";

// Fixed dates, so the leaderboards and roster have rows whatever today is.
const WITH_DATA = "?range=custom&from=2026-01-01&to=2026-08-20";
const WIDTH = 390;

test.use({ viewport: { width: WIDTH, height: 844 } });

for (const path of [
  "/", "/about", "/new-here", "/workouts", "/backblasts", "/glossary", "/faq",
  `/stats${WITH_DATA}`, `/stats/fngs${WITH_DATA}`, `/stats/qs${WITH_DATA}`, `/stats/ao/the-last-stand${WITH_DATA}`,
]) {
  test(`${path} does not scroll sideways on a phone`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    // Against the fixed width: innerWidth grows with the page under phone emulation.
    const widest = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(widest).toBeLessThanOrEqual(WIDTH);
  });
}
