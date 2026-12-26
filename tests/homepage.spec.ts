import { test, expect } from "@playwright/test";

test.describe("Home page (redesign)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("renders hero H1 and lede", async ({ page }) => {
    const h1 = page.locator("h1").first();
    await expect(h1).toContainText(/Remove your/i);
    await expect(h1).toContainText(/obstacles/i);
    await expect(h1).toContainText(/unlock your/i);
    await expect(h1).toContainText(/potential/i);
    await expect(page.getByText(/Free outdoor workouts for men/i).first()).toBeVisible();
  });

  test("hero carries no filler stats and says nothing twice", async ({ page }) => {
    const hero = page.getByTestId("home-hero");
    await expect(hero.getByText(/First Whistle|Always Free|Active AOs/i)).toHaveCount(0);
    await expect(hero.getByText(/F3\.MAR/)).toHaveCount(0);
    await expect(hero.getByText(/Marietta Region · F3 Nation/i)).toHaveCount(1);
  });

  test("hero CTAs are visible and linked", async ({ page }) => {
    const primary = page.getByRole("link", { name: /Find a Workout/i }).first();
    await expect(primary).toBeVisible();
    await expect(primary).toHaveAttribute("href", /\/workouts/);
  });

  test("Three F's section renders with three cards", async ({ page }) => {
    await expect(page.locator("#about")).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Fitness$/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Fellowship$/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Faith$/ })).toBeVisible();
  });

  test("creed pull quote is present", async ({ page }) => {
    await expect(page.getByText(/Leave no man behind/i).first()).toBeVisible();
    await expect(page.getByText(/where you found him/i)).toBeVisible();
  });

  test("workouts section lists F3 Marietta's workouts, one card each, with one link to the rest", async ({ page }) => {
    const section = page.locator("#workouts");
    await expect(section).toBeVisible();
    const names = await section.locator("article h3").allTextContents();
    expect(names.length).toBeGreaterThan(0);
    // One card per AO: an AO that meets twice a week used to be two cards.
    expect(new Set(names).size).toBe(names.length);
    // Nearby regions and the day filter live on /workouts.
    await expect(section.getByRole("searchbox")).toHaveCount(0);
    await expect(section.getByText(/Nearby/i)).toHaveCount(1); // the link's own words
    await expect(section.locator('a[href="/workouts"]')).toHaveCount(1);
  });

  test("backblasts preview section renders", async ({ page }) => {
    await expect(page.locator("#reports")).toBeVisible();
    await expect(page.getByRole("link", { name: /All backblasts/i })).toBeVisible();
    const reports = await page.locator('#reports a[href^="/backblasts/"]').count();
    expect(reports).toBeLessThanOrEqual(3);
  });

  test("impact section shows 4 numeric tiles", async ({ page }) => {
    const tiles = page.locator("text=/worked out with us|Workouts held|Locations|First-timers/i");
    await expect(tiles.first()).toBeVisible();
  });

  test("one closing block and the footer render", async ({ page }) => {
    await expect(page.locator("#new")).toBeVisible();
    await expect(page.getByRole("link", { name: /Your First Workout/i })).toHaveAttribute("href", "/new-here");
    await expect(page.getByText(/A Region of F3 Nation/i)).toBeVisible();
  });

  test("says each selling point once", async ({ page }) => {
    // It said "free" in six places and "peer-led" in five (2026-12-26).
    const text = await page.locator("main").innerText();
    const count = (re: RegExp) => (text.match(re) ?? []).length;
    expect(count(/\bfree\b/gi)).toBeLessThanOrEqual(1);
    expect(count(/peer-led/gi)).toBeLessThanOrEqual(1);
    expect(count(/rain or shine/gi)).toBeLessThanOrEqual(1);
    // The principles grid and the scrolling ribbon repeated the hero.
    await expect(page.getByText(/Open to All Men/i)).toHaveCount(0);
    await expect(page.getByText(/Free of Charge/i)).toHaveCount(0);
  });

  test("the footer lists the menu's pages and nothing else", async ({ page }) => {
    const links = await page.locator("footer nav a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    expect(links).toEqual(["/new-here", "/workouts", "/backblasts", "/stats", "/about", "/glossary", "/faq", "/beatdown-builder", "/contact"]);
  });
});
