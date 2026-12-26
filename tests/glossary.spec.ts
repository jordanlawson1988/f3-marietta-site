import { test, expect } from "@playwright/test";

test.describe("Glossary page", () => {
  test("header and search render under the one name, F3 Terms", async ({ page }) => {
    await page.goto("/glossary");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/F3 Terms/i);
    await expect(page.getByRole("searchbox")).toBeVisible();
  });

  test("shows one letter at a time, not all 1,690 terms", async ({ page }) => {
    await page.goto("/glossary");
    const letter = page.getByTestId("glossary-letter");
    await expect(letter.getByRole("heading", { level: 2 })).toHaveText("A");
    const shown = await letter.locator("[id]").count();
    expect(shown).toBeGreaterThan(5);
    expect(shown).toBeLessThan(400);
    await expect(page.locator("#merkin")).toHaveCount(0);

    await page.getByTestId("glossary-letters").getByRole("button", { name: "Letter M" }).click();
    await expect(letter.getByRole("heading", { level: 2 })).toHaveText("M");
    await expect(page.locator("#merkin")).toBeVisible();
  });

  test("search looks across every letter", async ({ page }) => {
    await page.goto("/glossary");
    await page.getByRole("searchbox").fill("merkin");
    await expect(page.locator("#merkin")).toBeVisible();
    await expect(page.getByTestId("glossary-count")).toContainText(/\d+ matched/);
  });

  test("a link to a term opens that term's letter", async ({ page }) => {
    await page.goto("/glossary#merkin");
    await expect(page.locator("#merkin")).toBeVisible();
    await expect(page.locator("#merkin")).toBeInViewport();
  });
});
