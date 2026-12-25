import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { SITE_PAGES } from "../src/lib/search/sitePages";

const page = readFileSync("src/app/community/page.tsx", "utf8");

test("the community page lists no events written into the code", () => {
  // It showed a Habitat build day "Upcoming · May 17", a monthly Coffeeteria
  // and a November Convergence. They were placeholder copy from April 2026
  // and none was a real event (Jordan, 2026-12-25).
  for (const invented of [/Habitat/i, /Build Day/i, /Coffeeteria/i, /Convergence/i, /UPCOMING/, /MONTHLY ·/, /ANNUAL ·/]) {
    assert.doesNotMatch(page, invented);
  }
  assert.doesNotMatch(page, /const ENTRIES/);
});

test("the community page does not promise a list it no longer has", () => {
  assert.doesNotMatch(page, /on the books/i);
  assert.doesNotMatch(page, /Ledger/);
});

test("search does not send people to the community page for events", () => {
  const doc = SITE_PAGES.find((p) => p.url === "/community");
  assert.ok(doc, "the page is still in the search corpus");
  assert.doesNotMatch(`${doc.text} ${(doc.keywords ?? []).join(" ")}`, /events|ledger/i);
});
