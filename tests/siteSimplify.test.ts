import { test } from "node:test";
import { strict as assert } from "node:assert";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import nextConfig from "../next.config";
import { FOOTER_LINKS, NAV_ITEMS, flattenNav } from "../src/lib/constants/navigation";
import { FEATURED_FAQ_SLUGS } from "../src/lib/constants/faqFeatured";
import { SITE_PAGES } from "../src/lib/search/sitePages";
import { HERO_SLOTS } from "../src/lib/constants/heroSlots";
import { KpiTile } from "../src/components/stats/KpiTile";
import { FIRST_TIMER_PAGE_INSIDER, FIRST_TIMER_PAGE_INSIDER_CAPS } from "./fixtures/insiderTerms";

/**
 * The site was trimmed on 2026-12-26 (Jordan: "too verbose", "plain language
 * anyone could understand"). These hold the cuts in place: one first-timer
 * page, one name per thing, and each selling point said once on the home page.
 */

const read = (file: string) => readFileSync(file, "utf8");
const pageFile = (href: string) => join("src/app", href === "/" ? "" : href, "page.tsx");
/** Source with comments removed, so a rule about wording reads the wording. */
const copyOf = (file: string) =>
  read(file)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const allSource = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => join(dir, f));

// ---------------------------------------------------------------- pages

test("a first-timer has one page, not three", () => {
  assert.ok(existsSync(pageFile("/new-here")));
  for (const gone of ["/fng", "/what-to-expect"]) {
    assert.equal(existsSync(pageFile(gone)), false, `${gone} still has a page`);
  }
});

test("the community page is gone: it said what the home page already says", () => {
  assert.equal(existsSync(pageFile("/community")), false);
});

test("old addresses still land somewhere", async () => {
  assert.ok(nextConfig.redirects, "next.config has redirects");
  const redirects = await nextConfig.redirects!();
  const to = (source: string) => redirects.find((r) => r.source === source)?.destination;
  assert.equal(to("/fng"), "/new-here");
  assert.equal(to("/what-to-expect"), "/new-here");
  assert.equal(to("/community"), "/about");
});

test("New Here keeps what the two merged pages added", () => {
  const page = copyOf(pageFile("/new-here"));
  assert.match(page, /Friendly New Guy/, "what FNG means (was /fng)");
  assert.match(page, /F3 name|nickname/i, "the F3 name (was /fng)");
  assert.match(page, /at your own risk/i, "the disclaimer (was /what-to-expect)");
});

test("first-timer copy names no clock time, so it cannot drift from the schedule", () => {
  // /new-here said "arrive at 05:25 for 05:30" and the home page closed on a
  // giant "05:30" while Saturday starts at 6:00.
  const clock = /\b0?5:[0-5]\d\b|\b0?6:[0-5]\d\b/;
  for (const file of [pageFile("/new-here"), "src/components/home/ImpactSection.tsx", "src/components/home/HomeHero.tsx"]) {
    assert.doesNotMatch(copyOf(file), clock, file);
  }
});

// ----------------------------------------------------------- navigation

test("the footer lists the same pages as the menu", () => {
  const menu = flattenNav(NAV_ITEMS).filter((l) => l.href !== "/").map((l) => l.href);
  assert.deepEqual(FOOTER_LINKS.map((l) => l.href), menu);
  assert.deepEqual(
    FOOTER_LINKS.map((l) => l.name),
    flattenNav(NAV_ITEMS).filter((l) => l.href !== "/").map((l) => l.name),
    "and calls them by the same names",
  );
});

test("every menu and footer link has a page", () => {
  for (const link of flattenNav(NAV_ITEMS)) {
    assert.ok(existsSync(pageFile(link.href)), `${link.name} -> ${link.href}`);
  }
});

test("Navbar and Footer take their links from the one list", () => {
  assert.match(read("src/components/layout/Navbar.tsx"), /from "@\/lib\/constants\/navigation"/);
  const footer = read("src/components/layout/Footer.tsx");
  assert.match(footer, /from "@\/lib\/constants\/navigation"/);
  assert.doesNotMatch(footer, /href: "\//, "no second list of internal links in the footer");
});

test("the glossary has one name: F3 Terms", () => {
  const name = flattenNav(NAV_ITEMS).find((l) => l.href === "/glossary")?.name;
  assert.equal(name, "F3 Terms");
  const page = copyOf(pageFile("/glossary"));
  assert.match(page, /F3 Terms/);
  assert.doesNotMatch(page, /Lexicon\s*(<br \/>)?\s*&amp; Exicon/);
});

test("every page the search can send someone to exists", () => {
  for (const doc of SITE_PAGES) {
    assert.ok(doc.url && existsSync(pageFile(doc.url)), `${doc.id} -> ${doc.url}`);
  }
});

test("photo slots exist only for surfaces that show a photo", () => {
  const used = new Set<string>();
  for (const file of allSource("src")) {
    for (const m of read(file).matchAll(/getHeroPhotoForSlot\("([A-Za-z]+)"\)/g)) used.add(m[1]!);
  }
  assert.deepEqual(Object.keys(HERO_SLOTS).sort(), [...used].sort());
  const numbers = Object.values(HERO_SLOTS);
  assert.equal(new Set(numbers).size, numbers.length, "no two surfaces share a photo");
});

// ------------------------------------------------------------ home page

const homeSections = () => {
  const home = read(pageFile("/"));
  return [...home.matchAll(/from "@\/components\/home\/(\w+)"/g)].map((m) => `src/components/home/${m[1]}.tsx`);
};

test("the home page says it is free once, not six times", () => {
  const copy = homeSections().map(copyOf).join("\n");
  const count = (re: RegExp) => (copy.match(re) ?? []).length;
  assert.ok(count(/\bfree\b/gi) <= 1, `"free" x${count(/\bfree\b/gi)}`);
  assert.ok(count(/peer-led/gi) <= 1, `"peer-led" x${count(/peer-led/gi)}`);
  assert.ok(count(/rain or shine/gi) <= 1, `"rain or shine" x${count(/rain or shine/gi)}`);
});

test("the home page has no principles grid, ribbon or second closing block", () => {
  const home = read(pageFile("/"));
  for (const gone of ["CreedPrinciplesSection", "MarqueeRibbon", "JoinCTASection"]) {
    assert.doesNotMatch(home, new RegExp(gone));
  }
});

test("the scrolling ribbon is gone from every page", () => {
  assert.equal(existsSync("src/components/layout/MarqueeRibbon.tsx"), false);
  for (const file of allSource("src")) assert.doesNotMatch(read(file), /MarqueeRibbon/, file);
});

test("the home page lists Marietta's workouts only, with one link to the rest", () => {
  const section = copyOf("src/components/home/WorkoutsPreviewSection.tsx");
  assert.match(section, /region_slug === "marietta"|mariettaOnly/);
  assert.equal((section.match(/href="\/workouts"/g) ?? []).length, 1);
  assert.doesNotMatch(section, /WorkoutsFilter/, "no day filter for three cards");
});

test("the home page shows three backblasts, not six", () => {
  assert.match(read("src/components/home/BackblastsPreviewSection.tsx"), /pageSize: 3\b/);
});

test("insider words are off the first-timer path", () => {
  // Words a man who has never been cannot know. They stay in backblasts,
  // stats and the builder, which the PAX use.
  const files = [
    ...homeSections(),
    pageFile("/new-here"),
    pageFile("/workouts"),
    pageFile("/contact"),
    "src/components/home/WorkoutsFilter.tsx",
    "src/components/layout/TopBar.tsx",
    "src/components/layout/Footer.tsx",
  ];
  const insider = FIRST_TIMER_PAGE_INSIDER;
  const insiderCaps = FIRST_TIMER_PAGE_INSIDER_CAPS;
  for (const file of files) {
    // JSX text and string literals only: identifiers such as aoName are code.
    const words = copyOf(file)
      .replace(/className="[^"]*"/g, "")
      // A term taught in passing is fine: "who led it (the Q) and who came (the PAX)".
      .replace(/\(the (Q|PAX)\)/g, "")
      .replace(/\b(import|from|const|type|export)\b[^\n]*\n/g, "\n")
      .replace(/\b[a-z]+[A-Z]\w*|\w+_\w+|ao\.\w+|\{[^{}"'`]*\}/g, " ");
    assert.doesNotMatch(words, insider, file);
    assert.doesNotMatch(words, insiderCaps, file);
  }
});

// ------------------------------------------------------------------ FAQ

test("the FAQ opens on a dozen first-timer questions, each a real entry", () => {
  assert.ok(FEATURED_FAQ_SLUGS.length >= 10 && FEATURED_FAQ_SLUGS.length <= 14, `${FEATURED_FAQ_SLUGS.length}`);
  assert.equal(new Set(FEATURED_FAQ_SLUGS).size, FEATURED_FAQ_SLUGS.length);
  for (const slug of FEATURED_FAQ_SLUGS) {
    assert.ok(existsSync(join("data/content/faq", `${slug}.md`)), slug);
  }
});

test("the dozen are first-timer questions, not term definitions", () => {
  for (const slug of FEATURED_FAQ_SLUGS) assert.doesNotMatch(slug, /^what-is-|^who-is-the-/, slug);
});

// ---------------------------------------------------------------- stats

test("a number tile shows no comparison when there is nothing to compare", () => {
  // Every tile read "— VS LAST MO" with compare switched off.
  const html = renderToStaticMarkup(
    createElement(KpiTile, { label: "workouts", value: 15, delta: { prior: null, label: "vs last mo" } }),
  );
  assert.doesNotMatch(html, /vs last mo/i);
  const compared = renderToStaticMarkup(
    createElement(KpiTile, { label: "workouts", value: 15, delta: { prior: 10, label: "vs last mo" } }),
  );
  assert.match(compared, /50% vs last mo/);
});

test("the stats pages carry no analyst notes", () => {
  const notes = /ISO week|Top-N|≥20%|posts placed|trend overlay|5-second read|region BI|pre-dawn/i;
  for (const file of [...allSource("src/app/stats"), ...allSource("src/components/stats")]) {
    assert.doesNotMatch(copyOf(file), notes, file);
  }
});

// -------------------------------------------------------------- builder

test("the ledger does not say the knowledge is rebuilt daily", () => {
  // Since the $5 budget it rebuilds at most once a week.
  assert.doesNotMatch(read("src/app/beatdown-builder/ledger/LedgerClient.tsx"), /daily reconcile|rebuilt daily|Rebuilt by the daily/i);
});
