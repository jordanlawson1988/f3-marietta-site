import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildBackblastDescription } from "../src/lib/backblast/backblastSummaryLine";

test("description is the AO plus the summary line, never raw content", () => {
  assert.equal(
    buildBackblastDescription("The Battlefield", "18 PAX · Q Sunshine · Dec 10, 2026"),
    "The Battlefield · 18 PAX · Q Sunshine · Dec 10, 2026",
  );
  assert.equal(buildBackblastDescription(null, ""), "F3 Marietta backblast");
  assert.equal(buildBackblastDescription(null, "Dec 10, 2026"), "F3 Marietta · Dec 10, 2026");
});
