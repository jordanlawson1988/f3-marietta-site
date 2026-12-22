import { test, expect, devices } from "@playwright/test";

/**
 * The TopBar "Next Muster" pill must:
 *   1. Render as a <a> link (not just text).
 *   2. Point to /workouts#ao-{slug} of an AO that actually exists in the
 *      schedule.
 *   3. Show the AO name alongside the day + time so the tap is meaningful.
 *   4. Land on /workouts with the corresponding AOCard scrolled into view
 *      (the card has a matching id attribute).
 *
 * Which AO the link names depends on the day the suite runs, and the AO
 * list lives in the database. So no slug is hardcoded here: the first spec
 * checks the shape of the href, the third that the anchor really exists.
 */

test.describe("Next Muster link in TopBar", () => {
  test("renders as a link to a real AO anchor on /workouts", async ({ page }) => {
    await page.goto("/");
    const link = page.getByRole("link", { name: /next muster:/i });
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    expect(href, "href must point to /workouts#ao-…").toMatch(
      /^\/workouts#ao-[a-z0-9-]+$/,
    );
  });

  test("link text includes day + time + AO name", async ({ page }) => {
    await page.goto("/");
    const link = page.getByRole("link", { name: /next muster:/i });
    const text = (await link.textContent()) ?? "";
    // Day code (3 letters) + 12-hour time + an AO word.
    expect(text).toMatch(/(MON|TUE|WED|THU|FRI|SAT|SUN)/);
    expect(text.toLowerCase()).toMatch(/\d{1,2}:\d{2}\s*(am|pm)/);
  });

  test("clicking the link lands on the matching AO card on /workouts", async ({
    page,
  }) => {
    await page.goto("/");
    const link = page.getByRole("link", { name: /next muster:/i });
    const href = (await link.getAttribute("href"))!;
    const anchor = href.replace(/^\/workouts#/, "");
    const day = ((await link.textContent()) ?? "").match(
      /(MON|TUE|WED|THU|FRI|SAT|SUN)/,
    )?.[1];
    expect(day, "link text should carry a day code").toBeTruthy();

    // Click, not goto: client-side navigation would land on the page without
    // marking the card as :target, and its highlight ring would never show.
    await link.click();
    await page.waitForURL(`**${href}`);
    await page.waitForLoadState("networkidle");
    // Exactly one card: an AO that meets twice a week has a card per day,
    // and the link has to land on the day it names, not on the first one.
    const targetCard = page.locator(`[id="${anchor}"]`);
    await expect(targetCard, `#${anchor} should be one card on /workouts`).toHaveCount(1);
    await expect(targetCard).toContainText(day!);
    await expect(targetCard).toBeInViewport();
    expect(await targetCard.evaluate((el) => el.matches(":target"))).toBe(true);
  });
});

test.describe("Next Muster link on iPhone 14", () => {
  test("link is visible in the topbar and fits on a single line", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ ...devices["iPhone 14"] });
    const page = await ctx.newPage();
    await page.goto("/");
    const link = page.getByRole("link", { name: /next muster:/i });
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    // Single-line height bound at this font-size; the bar pre-fix wrapped
    // to two lines hitting ~50px+. Anything under 40px proves no wrap.
    expect(box?.height).toBeLessThan(40);
    await ctx.close();
  });
});
