import { test } from "node:test";
import { strict as assert } from "node:assert";
import { extractTitle } from "../src/lib/slack/normalizeSlackMessage";

const t = (text: string) => extractTitle({}, { text });

test("extractTitle requires a separator after backblast/preblast", () => {
  assert.equal(t("Backblast is there, but we forgot to take a picture"), null);
  assert.equal(t("Backblast and pic?"), null);
  assert.equal(t("Backblast! Germantown"), "Germantown");
  assert.equal(t("*Backblast! Germantown*"), "Germantown");
  assert.equal(t("Preblast: 4 Corners BD"), "4 Corners BD");
  assert.equal(t("Backblast - Trail Trial for Monday Mornings"), "Trail Trial for Monday Mornings");
  assert.equal(t("Backblast:// Run/Jog - with a few strides"), "Run/Jog - with a few strides");
  assert.equal(t("Backblast://"), null);
  assert.equal(t("Backblast!"), null);
});

test("extractTitle prefers the payload title", () => {
  assert.equal(extractTitle({ title: "Payload" }, { text: "Backblast! X" }), "Payload");
});
