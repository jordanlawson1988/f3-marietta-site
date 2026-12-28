import { test, expect } from "@playwright/test";
import { paintBeforeReactRenders } from "./fixtures/earlyAnimationFrame";
import { CONTACT_EMAIL } from "../src/lib/constants/contact";

const PAGES = [
  { path: "/about", title: /About/i },
  { path: "/workouts", title: /Find Your/i },
  { path: "/backblasts", title: /Backblasts/i },
  { path: "/new-here", title: /Your First/i },
  { path: "/contact", title: /Contact Us/i },
  { path: "/glossary", title: /F3 Terms/i },
  { path: "/faq", title: /Common/i },
];

test.describe("Public sub-pages smoke", () => {
  for (const { path, title } of PAGES) {
    test(`${path} renders with its hero title`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(title);
      await expect(page.getByText(/A Region of F3 Nation/i)).toBeVisible();
    });
  }
});

test.describe("Contact page", () => {
  test("shows the region's one mailbox, once, and every way to write goes there", async ({ page }) => {
    await page.goto("/contact");

    const address = page.getByTestId("contact-email");
    await expect(address).toHaveCount(1);
    await expect(address).toHaveText(CONTACT_EMAIL);

    await expect(page.getByRole("link", { name: "Email", exact: true })).toHaveAttribute(
      "href",
      `mailto:${CONTACT_EMAIL}`,
    );
    // The assistant widget has a form of its own; this is the page's message form.
    await expect(page.locator("form").filter({ hasText: "Send a Message" })).toHaveAttribute(
      "action",
      `mailto:${CONTACT_EMAIL}`,
    );

    // The page used to list hello@, fng@ and press@ on the site's own domain;
    // none of them was ever set up.
    await expect(page.locator("main, body").first()).not.toContainText("@f3marietta.com");
  });
});

test.describe("Merged pages", () => {
  // FNGs and What to Expect said what New Here says; Community said what
  // About says. Their addresses still work.
  for (const [from, to] of [["/fng", "/new-here"], ["/what-to-expect", "/new-here"], ["/community", "/about"]]) {
    test(`${from} lands on ${to}`, async ({ page }) => {
      await page.goto(from);
      await expect(page).toHaveURL(new RegExp(`${to}$`));
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    });
  }
});

test.describe("New Here page", () => {
  test("walks a first-timer through the workout and names no clock time", async ({ page }) => {
    await page.goto("/new-here");
    const main = page.locator("body");
    await expect(page.locator("ol > li")).toHaveCount(5);
    await expect(main).toContainText("Friendly New Guy");
    await expect(main).toContainText("at your own risk");
    await expect(main).toContainText("F3 name");
    await expect(page.getByRole("heading", { name: "What to bring" })).toBeVisible();
    // The start time is on the Workouts page, read from the schedule. This
    // page said "arrive at 05:25 for 05:30" while Saturday starts at 6:00.
    await expect(page.locator("ol").getByRole("link", { name: "Workouts page" })).toHaveAttribute("href", "/workouts");
    expect(await page.locator("ol").innerText()).not.toMatch(/\d{1,2}:\d{2}/);
  });
});

test.describe("FAQ page", () => {
  test("opens on the first-timer questions and can show the rest", async ({ page }) => {
    await page.goto("/faq");
    // The menu and the chat button have aria-expanded buttons of their own.
    const questions = page.getByTestId("faq-list").locator("button[aria-expanded]").filter({ hasNotText: /^Show / });
    await expect(questions).toHaveCount(12);
    await expect(page.locator("#what-is-coffeeteria")).toHaveCount(0);

    // An answer is hidden until its question is opened.
    const first = page.locator("#what-happens-at-my-first-workout");
    await expect(first.getByTestId("faq-answer")).toBeHidden();
    await first.getByRole("button").click();
    await expect(first.getByTestId("faq-answer")).toBeVisible();

    await page.getByRole("button", { name: /^Show all \d+ questions$/ }).click();
    await expect(page.locator("#what-is-coffeeteria")).toBeVisible();
  });

  test("search looks through every question, not only the ones shown", async ({ page }) => {
    await page.goto("/faq");
    await page.getByRole("searchbox").fill("coffeeteria");
    await expect(page.locator("#what-is-coffeeteria")).toBeVisible();
    await expect(page.getByTestId("faq-count")).toContainText(/\d+ matched/);
  });

  test("the full list is grouped the way a newcomer looks for it, with term definitions last", async ({ page }) => {
    await page.goto("/faq");
    await page.getByRole("button", { name: /^Show all \d+ questions$/ }).click();
    const groups = page.getByTestId("faq-group");
    await expect(groups.locator("h2")).toHaveText([
      "Before you come",
      "At the workout",
      "About F3",
      "Getting more involved",
      "Words you'll hear",
    ]);
    // Each group leads with the questions the page opens on.
    await expect(groups.first().locator("button[aria-expanded]").first()).toHaveText(/What happens at my first workout\?/);
    await expect(groups.last().getByRole("link", { name: /All F3 terms/ })).toHaveAttribute("href", "/glossary");
  });

  test("a page an answer names is a link to that page", async ({ page }) => {
    await page.goto("/faq");
    const row = page.locator("#do-i-need-to-sign-up");
    await row.getByRole("button").click();
    await expect(row.getByTestId("faq-answer").getByRole("link", { name: "Workouts page" })).toHaveAttribute("href", "/workouts");
  });

  test("the opening answers read without F3 shorthand", async ({ page }) => {
    await page.goto("/faq");
    const answers = await page.getByTestId("faq-answer").allTextContents();
    expect(answers).toHaveLength(12);
    for (const answer of answers) expect(answer).not.toMatch(/\bAOs?\b|\bPAX\b|\bCOT\b|\bthe Six\b|\bGloom\b|\bposts?\b/);
  });

  test("a link to a question that is not on the opening list still opens it", async ({ page }) => {
    await page.goto("/faq#is-f3-for-women-too");
    await expect(page.locator("#is-f3-for-women-too button")).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#is-f3-for-women-too").getByTestId("faq-answer")).toBeVisible();
  });

  test("a link to a question lands on it even when the browser paints before the answer has opened", async ({ page }) => {
    await paintBeforeReactRenders(page);
    await page.goto("/faq#is-f3-for-women-too");
    await expect(page.locator("#is-f3-for-women-too")).toBeInViewport();
  });
});
