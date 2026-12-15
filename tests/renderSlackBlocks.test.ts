import { test } from "node:test";
import { strict as assert } from "node:assert";
import { renderSlackBlocksToHtml } from "../src/lib/slack/renderSlackBlocksToHtml";

// A hand-typed backblast arrives as a rich_text block. The TEXT channel
// (content_text) must keep the raw Slack id so stats can match the Q against
// f3_event_qs — exactly like the mrkdwn path already does (line: <@U..> -> @U..).
// The HTML channel (content_html) still resolves to the display name.
test("rich_text user mention keeps the Slack id in text, resolves the name in html", async () => {
  const blocks = [
    {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "text", text: "Q: " },
            { type: "user", user_id: "U0A9RDSRUGG" },
          ],
        },
      ],
    },
  ];

  const { html, text } = await renderSlackBlocksToHtml(blocks, async () => "Ray gun");

  assert.match(text, /@U0A9RDSRUGG/, "content_text must preserve the raw Slack id");
  assert.match(html, /Ray gun/, "content_html must show the resolved display name");
});

test("mrkdwn section converts emoji shortcodes before the italic pass, in html and text", async () => {
  const blocks = [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: "*Backblast!* :santa: GINGER :skull_and_crossbones: WEATHER: :partly_sunny: 46°F 10:16:7",
      },
    },
  ];
  const { html, text } = await renderSlackBlocksToHtml(blocks);
  assert.ok(html.includes("\u{1F385}") && html.includes("☠️") && html.includes("⛅"));
  assert.ok(!html.includes("<em>"), "underscores in shortcodes must not become italics");
  assert.ok(html.includes("10:16:7"));
  assert.ok(text.includes("☠️") && !text.includes(":santa:"));
});

test("plain-text section, header and context convert shortcodes", async () => {
  const { html, text } = await renderSlackBlocksToHtml([
    { type: "section", text: { type: "plain_text", text: ":muscle: plain" } },
    { type: "header", text: { type: "plain_text", text: ":santa: Header" } },
    { type: "context", elements: [{ type: "mrkdwn", text: ":ladder: ctx" }] },
  ]);
  for (const e of ["\u{1F4AA}", "\u{1F385}", "\u{1FA9C}"]) {
    assert.ok(html.includes(e), `html has ${e}`);
    assert.ok(text.includes(e), `text has ${e}`);
  }
});

test("rich_text emoji without unicode resolves from its name", async () => {
  const { html, text } = await renderSlackBlocksToHtml([
    {
      type: "rich_text",
      elements: [
        { type: "rich_text_section", elements: [{ type: "emoji", name: "santa" }, { type: "emoji", name: "nope_zzz" }] },
      ],
    },
  ]);
  assert.ok(html.includes("\u{1F385}") && text.includes("\u{1F385}"));
  assert.ok(html.includes(":nope_zzz:"));
});

test("link tokens and code spans are not touched by emoji conversion", async () => {
  const { html, text } = await renderSlackBlocksToHtml([
    {
      type: "section",
      text: { type: "mrkdwn", text: "<https://x.com/a:smile:b> and `:smile:` and :smile:" },
    },
  ]);
  assert.ok(html.includes('href="https://x.com/a:smile:b"'), html);
  assert.ok(html.includes("<code>:smile:</code>"), html);
  assert.ok(html.endsWith("\u{1F604}</p>"), html);
  assert.equal(text, "https://x.com/a:smile:b and :smile: and \u{1F604}");
});

test("Slack-escaped entities are decoded once, tokens still work", async () => {
  const { html, text } = await renderSlackBlocksToHtml([
    { type: "section", text: { type: "mrkdwn", text: "Tom &amp; Jerry <https://x.com|link> &lt;b&gt; <@U1ABCDEFGH>" } },
    { type: "section", text: { type: "plain_text", text: "A &amp; B" } },
  ], async () => "Sam");
  assert.ok(html.includes("Tom &amp; Jerry"), html);
  assert.ok(!html.includes("&amp;amp;"), html);
  assert.ok(html.includes('<a href="https://x.com"'), html);
  assert.ok(html.includes("&lt;b&gt;"), html);
  assert.ok(html.includes('<span class="mention">@Sam</span>'), html);
  assert.ok(text.includes("Tom & Jerry link <b> @U1ABCDEFGH"), text);
  assert.ok(text.includes("A & B") && html.includes("A &amp; B"));
});
