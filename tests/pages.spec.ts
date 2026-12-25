import { test, expect } from "@playwright/test";
import { CONTACT_EMAIL } from "../src/lib/constants/contact";

const PAGES = [
  { path: "/about", title: /Men\. Marietta\./i },
  { path: "/workouts", title: /Find Your/i },
  { path: "/backblasts", title: /From the/i },
  { path: "/new-here", title: /Your First/i },
  { path: "/contact", title: /Find us\./i },
  { path: "/fng", title: /Friendly/i },
  { path: "/glossary", title: /Lexicon/i },
  { path: "/community", title: /Fellowship/i },
  { path: "/what-to-expect", title: /First/i },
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

test.describe("Community page", () => {
  test("lists no events: the three it used to show were placeholder copy", async ({ page }) => {
    await page.goto("/community");
    const main = page.locator("body");
    for (const invented of ["Habitat", "Build Day", "Coffeeteria · Kennesaw", "Convergence", "on the books"]) {
      await expect(main).not.toContainText(invented);
    }
    // What is left: the header and the way to ask.
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Fellowship");
    await expect(page.getByRole("link", { name: "Contact Us" })).toHaveAttribute("href", "/contact");
  });
});
