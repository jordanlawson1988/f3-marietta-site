import { test, expect } from "@playwright/test";
import { adminNav, hasAdminCreds, loginThroughForm } from "./helpers/adminLogin";

test("signing in at /admin lands on the analytics dashboard", async ({ page }) => {
  if (!hasAdminCreds) test.skip();
  await loginThroughForm(page);
  await expect(page).toHaveURL(/\/admin\/analytics$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(adminNav(page).getByRole("link", { name: "Dashboard" })).toHaveAttribute(
    "href",
    "/admin/analytics",
  );
});
