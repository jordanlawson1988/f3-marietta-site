import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  replaceEmojiShortcodes,
  replaceEmojiShortcodesInHtml,
} from "../src/lib/slack/emojiShortcodes";

test("known shortcodes become Unicode", () => {
  assert.equal(replaceEmojiShortcodes(":santa: GINGER :santa:"), "\u{1F385} GINGER \u{1F385}");
  assert.equal(replaceEmojiShortcodes("WEATHER: :partly_sunny: 46°F"), "WEATHER: ⛅ 46°F");
  assert.equal(replaceEmojiShortcodes(":ladder: :flying_disc:"), "\u{1FA9C} \u{1F94F}");
});

test("workspace custom alias flex maps to the flexed biceps", () => {
  assert.equal(replaceEmojiShortcodes(":flex:"), "\u{1F4AA}");
});

test("skin tone modifier following another emoji is applied", () => {
  assert.equal(replaceEmojiShortcodes(":muscle::skin-tone-3:"), "\u{1F4AA}\u{1F3FC}");
});

test("unknown names and colon runs are left alone", () => {
  assert.equal(replaceEmojiShortcodes("10:16:7"), "10:16:7");
  assert.equal(replaceEmojiShortcodes(":not_a_real_emoji_xyz:"), ":not_a_real_emoji_xyz:");
  assert.equal(replaceEmojiShortcodes("Time: 5:30:00 :santa:"), "Time: 5:30:00 \u{1F385}");
});

test("an unknown code does not swallow the opening colon of the next code", () => {
  assert.equal(replaceEmojiShortcodes("x:foo:santa:"), "x:foo\u{1F385}");
});

test("mangled text form (underscores eaten) is repaired", () => {
  assert.equal(replaceEmojiShortcodes(":skullandcrossbones:"), "☠️");
});

test("empty and non-string-ish input is safe", () => {
  assert.equal(replaceEmojiShortcodes(""), "");
  assert.equal(replaceEmojiShortcodesInHtml(""), "");
});

test("html: replaces in text nodes only", () => {
  const html = '<p>:santa: <a href="https://x.test/:santa:" title=":santa:">:santa:</a></p>';
  assert.equal(
    replaceEmojiShortcodesInHtml(html),
    '<p>\u{1F385} <a href="https://x.test/:santa:" title=":santa:">\u{1F385}</a></p>',
  );
});

test("html: mangled <em> form is repaired when the name is known", () => {
  assert.equal(
    replaceEmojiShortcodesInHtml("<p>:skull<em>and</em>crossbones:</p>"),
    "<p>☠️</p>",
  );
});

test("html: legitimate italics and unknown names are untouched", () => {
  const html = "<p>_ok_ <em>hello</em> :foo<em>bar</em>baz: 10:16:7</p>";
  assert.equal(replaceEmojiShortcodesInHtml(html), html);
});

test("prototype keys are not emoji", () => {
  for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
    assert.equal(replaceEmojiShortcodes(`:${name}:`), `:${name}:`);
  }
});

test("numeric-only names do not convert inside digit runs", () => {
  assert.equal(replaceEmojiShortcodes("5:100:30"), "5:100:30");
  assert.equal(replaceEmojiShortcodes("10:100:5"), "10:100:5");
  assert.equal(replaceEmojiShortcodes("a +1: :+1:"), "a +1: \u{1F44D}");
  assert.equal(replaceEmojiShortcodes("Great :100:"), "Great \u{1F4AF}");
});

test("glued-on codes after letters, apostrophes and digits still convert", () => {
  assert.equal(replaceEmojiShortcodes("Milton’s Ladder:ladder:"), "Milton’s Ladder\u{1FA9C}");
  assert.equal(replaceEmojiShortcodes("2.0:skullandcrossbones:"), "2.0☠️");
});

test("underscore-stripped fallback only applies to names with two or more underscores", () => {
  assert.equal(replaceEmojiShortcodes("Note:redcar:"), "Note:redcar:");
  assert.equal(replaceEmojiShortcodes(":flyingdisc:"), ":flyingdisc:");
  assert.equal(replaceEmojiShortcodes(":skullandcrossbones:"), "☠️");
});

test("html display collapses double-escaped entities in text nodes only", () => {
  assert.equal(
    replaceEmojiShortcodesInHtml('<p>Tom &amp;amp; Jerry &amp;lt;b&amp;gt; <a href="/x?a=1&amp;amp;b=2">x &amp;amp; y</a></p>'),
    '<p>Tom &amp; Jerry &lt;b&gt; <a href="/x?a=1&amp;amp;b=2">x &amp; y</a></p>',
  );
  assert.equal(replaceEmojiShortcodesInHtml("<p>fine &amp; fine</p>"), "<p>fine &amp; fine</p>");
});
