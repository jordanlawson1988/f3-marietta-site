import { expect, test, type Cookie, type Locator, type Page } from "@playwright/test";

// Set ADMIN_EMAIL + ADMIN_PASSWORD to run the admin specs; they skip otherwise.
// They write to the database, so never point them at production.
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
export const hasAdminCreds = !!ADMIN_EMAIL && !!ADMIN_PASSWORD;

/** The admin nav, told apart from the public site nav by a link only it has. */
export function adminNav(page: Page): Locator {
  return page.locator("nav").filter({ has: page.getByRole("link", { name: "AO Channels" }) });
}

/** Sign in through the form, as an admin does. One spec covers this path. */
export async function loginThroughForm(page: Page) {
  await page.goto("/admin");
  await page.locator("#admin-email").fill(ADMIN_EMAIL);
  await page.locator("#admin-password").fill(ADMIN_PASSWORD);
  // The public nav is on this page before sign-in finishes, so wait for the
  // admin one. Click again if the sign-in limit (see below) turned us away.
  await expect(async () => {
    await page.getByRole("button", { name: "Sign In" }).click({ timeout: 1_000 });
    await expect(adminNav(page)).toBeVisible({ timeout: 5_000 });
  }).toPass({ intervals: [3_000, 6_000], timeout: 25_000 });
}

let session: Cookie[] | null = null;

/** Start signed in. Each worker signs in once: Better Auth limits sign-ins to a few per 10 seconds. */
export async function loginAdmin(page: Page) {
  if (!session) {
    const origin = new URL(test.info().project.use.baseURL!).origin;
    await expect(async () => {
      const res = await page.request.post("/api/auth/sign-in/email", {
        headers: { origin },
        data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
      });
      expect(res.status()).toBe(200);
    }).toPass({ intervals: [2_000, 4_000, 6_000], timeout: 25_000 });
    session = await page.context().cookies();
  }
  await page.context().addCookies(session);
}
