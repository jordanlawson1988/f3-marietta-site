import { test } from "node:test";
import { strict as assert } from "node:assert";
import { summarizeBackblast } from "../src/lib/backblast/summarizeBackblast";
import {
  weekdayFromEventDate,
  formatClockTime,
  resolveStartTime,
  buildBackblastSummaryLine,
} from "../src/lib/backblast/backblastSummaryLine";

const blank = { title: null, q_name: null, pax_count: null, content_html: null, content_text: null };

const TEXT =
  "Backblast! Cleveland Rocks!\nDATE: 2026-12-10\nAO: The Battlefield\nQ: @U0A59SKQQ82,\nPAX: @U0A56CVTD1B @U0A4U71RN4F\nFNGs: 1 Fukimo\nCOUNT: 9\nWARMUP: Mountain climbers";
const HTML =
  '<p><strong>Backblast! Cleveland Rocks!</strong><br><strong>DATE :</strong> 2026-12-10<br><strong>AO :</strong> The Battlefield<br><strong>Q :</strong> <span class="mention">@Sunshine</span> ,<br><strong>PAX :</strong> <span class="mention">@Dexter</span> <span class="mention">@Mr Clean</span> <span class="mention">@F\'Bomb</span> <span class="mention">@SeaLegs</span> , Fukimo<br><strong>FNGs :</strong> 1 Fukimo<br><strong>COUNT :</strong> 9<br>WARMUP: Mountain climbers</p>';

test("parses title, Q (first mention, spaces allowed) and COUNT from html", () => {
  const s = summarizeBackblast({ ...blank, content_html: HTML, content_text: TEXT });
  assert.deepEqual(s, { title: "Cleveland Rocks!", qName: "Sunshine", paxCount: 9 });
});

test("text only: title and COUNT parse, unresolved Slack id is never shown as Q", () => {
  const s = summarizeBackblast({ ...blank, content_text: TEXT });
  assert.equal(s.title, "Cleveland Rocks!");
  assert.equal(s.qName, null);
  assert.equal(s.paxCount, 9);
});

test("multi-word handle Q and mention count fallback when COUNT missing", () => {
  const html =
    '<p>Backblast! Kenmo DATE : 2026-12-09 Q : <span class="mention">@Brown Marble</span> , PAX : <span class="mention">@A</span> <span class="mention">@B</span> <span class="mention">@C</span> WARMUP: x <span class="mention">@Z</span></p>';
  const s = summarizeBackblast({ ...blank, content_html: html });
  assert.equal(s.title, "Kenmo");
  assert.equal(s.qName, "Brown Marble");
  assert.equal(s.paxCount, 3);
});

test("title with emoji shortcodes and a colon is converted", () => {
  const text = "Backblast! :santa: GINGER CLAUSE: THE AFTERMATH :santa:\nDATE: 2026-12-15\nPAX: @U1";
  assert.equal(summarizeBackblast({ ...blank, content_text: text }).title, "\u{1F385} GINGER CLAUSE: THE AFTERMATH \u{1F385}");
});

test("mangled skull shortcode in a title is repaired", () => {
  const text = "Backblast! :skullandcrossbones: Doom\nDATE: 2026-12-15";
  assert.equal(summarizeBackblast({ ...blank, content_text: text }).title, "☠️ Doom");
});

test("columns win over parsed content", () => {
  const s = summarizeBackblast({ title: "Column Title", q_name: "ColQ", pax_count: 4, content_html: HTML, content_text: TEXT });
  assert.deepEqual(s, { title: "Column Title", qName: "ColQ", paxCount: 4 });
});

test("hand-typed and empty content return nulls without throwing", () => {
  assert.deepEqual(summarizeBackblast(blank), { title: null, qName: null, paxCount: null });
  assert.deepEqual(
    summarizeBackblast({ ...blank, content_text: "Great workout today guys", content_html: "<p>Great workout</p>" }),
    { title: null, qName: null, paxCount: null },
  );
  assert.doesNotThrow(() => summarizeBackblast({ ...blank, content_html: "<<<&&&", content_text: "Q:" }));
});

test("weekday is timezone safe for strings and Dates", () => {
  assert.equal(weekdayFromEventDate("2026-12-15"), 2);
  assert.equal(weekdayFromEventDate("2026-12-13"), 0);
  assert.equal(weekdayFromEventDate("2026-12-15T00:00:00.000Z"), 2);
  assert.equal(weekdayFromEventDate(new Date(2026, 11, 15)), 2);
  assert.equal(weekdayFromEventDate(new Date(Date.UTC(2026, 11, 15))), 2);
  assert.equal(weekdayFromEventDate(null), null);
  assert.equal(weekdayFromEventDate("garbage"), null);
});

test("clock formatting", () => {
  assert.equal(formatClockTime("05:30:00"), "5:30 AM");
  assert.equal(formatClockTime("13:05"), "1:05 PM");
  assert.equal(formatClockTime("00:00:00"), "12:00 AM");
  assert.equal(formatClockTime("noon"), "noon");
  assert.equal(formatClockTime(null), null);
});

const schedule = { "The Battlefield": { 2: "05:30:00", 4: "05:30:00" }, Sunday: { 7: "07:00:00" } };

test("event_time wins, else schedule by AO and weekday, else null", () => {
  assert.equal(resolveStartTime({ event_time: "06:15:00", ao_display_name: "The Battlefield", event_date: "2026-12-15" }, schedule), "6:15 AM");
  assert.equal(resolveStartTime({ event_time: null, ao_display_name: "The Battlefield", event_date: "2026-12-15" }, schedule), "5:30 AM");
  assert.equal(resolveStartTime({ event_time: null, ao_display_name: "The Battlefield", event_date: "2026-12-16" }, schedule), null);
  assert.equal(resolveStartTime({ event_time: null, ao_display_name: "Black Ops", event_date: "2026-12-15" }, schedule), null);
  assert.equal(resolveStartTime({ event_time: null, ao_display_name: "Sunday", event_date: "2026-12-13" }, schedule), "7:00 AM", "7 is Sunday too");
  assert.equal(resolveStartTime({ event_time: null, ao_display_name: "The Battlefield", event_date: "2026-12-15" }, null), null);
});

test("summary line omits unknown parts", () => {
  assert.equal(
    buildBackblastSummaryLine({ paxCount: 18, qName: "SeaLegs", eventDate: "2026-12-15", time: "5:30 AM" }),
    "18 PAX · Q SeaLegs · Dec 15, 2026 · 5:30 AM",
  );
  assert.equal(buildBackblastSummaryLine({ paxCount: null, qName: null, eventDate: "2026-12-15", time: null }), "Dec 15, 2026");
  assert.equal(buildBackblastSummaryLine({ paxCount: null, qName: null, eventDate: null, time: null }), "");
});

test("decodes numeric and named entities in the Q handle", () => {
  for (const ent of ["&#039;", "&#x27;", "&#39;", "&apos;"]) {
    const html = `<p>Backblast! X DATE : 2026-12-10 Q : <span class="mention">@O${ent}Brien</span> PAX : <span class="mention">@A</span> COUNT : 3</p>`;
    assert.equal(summarizeBackblast({ ...blank, content_html: html }).qName, "O'Brien", ent);
  }
});

test("title needs a separator after Backblast and stops at the first label or line break", () => {
  const t = (s: string) => summarizeBackblast({ ...blank, content_text: s }).title;
  assert.equal(t("Backblast is there, but we forgot to take a picture\nDATE: 2026-12-10"), null);
  assert.equal(t("Backblast later but holy cow that was fun you guys!!!"), null);
  assert.equal(t("Backblast - Kenmo\nDATE: 2026-12-10"), "Kenmo");
  assert.equal(t("Backblast: Kenmo DATE: 2026-12-10"), "Kenmo");
  assert.equal(t("Backblast! Kenmo\nsome other line\nDATE: 2026-12-10"), "Kenmo");
  assert.equal(t("Backblast! Kenmo Q: Bob PAX: a"), "Kenmo");
  assert.equal(t("Backblast! " + "x".repeat(150) + " DATE: 1"), null);
});

test("hand-typed Q accepts a short plain name, trimmed", () => {
  const q = (s: string) => summarizeBackblast({ ...blank, content_text: s }).qName;
  assert.equal(q("Backblast! X\nDATE: 2026-12-10\nQ: Knope,\nPAX: a"), "Knope");
  assert.equal(q("Q: Knope"), "Knope");
  assert.equal(q("Q: " + "y".repeat(80)), null);
  assert.equal(q("Q:"), null);
});

test("PAX mention-count fallback needs a bounded segment of mentions only", () => {
  const html = (pax: string) => `<p>PAX : ${pax}</p>`;
  const m = (n: string) => `<span class="mention">@${n}</span>`;
  const count = (h: string) => summarizeBackblast({ ...blank, content_html: h }).paxCount;
  assert.equal(count(html(`${m("A")} ${m("B")} COT : x`)), 2);
  assert.equal(count(html(`${m("A")} ${m("B")} ${m("C")} <strong>NOTES :</strong> x`)), 3);
  assert.equal(count(html(`${m("A")} ${m("B")}`)), null, "unbounded segment");
  assert.equal(count(html(`${m("A")} Bob WEATHER : x`)), null, "plain name present");
  assert.equal(count(html(`${m("A")} , ${m("B")} MARY : x`)), 2, "separators are fine");
  assert.equal(count("<p>COUNT : 7 PAX : a</p>"), 7);
});

test("a sentence stored as the title is rejected even when its emoji was converted in the content", () => {
  const s = summarizeBackblast({
    title: "later but that was fun!!! :facepunch::skin-tone-2:",
    q_name: null, pax_count: null, content_html: null,
    content_text: "Backblast later but that was fun!!! \u{1F44A}\u{1F3FB}",
  });
  assert.equal(s.title, null);
});

test("a title typed on the line below the Backblast header is used", () => {
  const s = summarizeBackblast({
    title: "//", q_name: null, pax_count: null, content_html: null,
    content_text: "Backblast://\n\nRun/Jog - with a few strides\nPAX: @Tadpole\nWHAT: run 4.5 miles",
  });
  assert.equal(s.title, "Run/Jog - with a few strides");
});

test("an untitled header followed by a field line has no title", () => {
  const s = summarizeBackblast({
    title: null, q_name: null, pax_count: null, content_html: null,
    content_text: "Backblast! \nDATE: 2026-06-23\nAO: The Battlefield",
  });
  assert.equal(s.title, null);
});
