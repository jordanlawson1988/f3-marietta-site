import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import matter from "gray-matter";
import { FAQ_CATEGORIES, FAQ_TERMS_CATEGORY } from "../src/lib/constants/faqCategories";
import { FEATURED_FAQ_SLUGS } from "../src/lib/constants/faqFeatured";
import { flattenNav, NAV_ITEMS } from "../src/lib/constants/navigation";
import { groupFaqEntries } from "../src/lib/faq/groupFaq";
import { loadFaqEntries } from "../src/lib/faq/loadFaq";
import { splitPageLinks } from "../src/lib/faq/pageLinks";
import { buildSearchAnswerRequest } from "../src/lib/search/answer";
import { getStaticDocs } from "../src/lib/search/staticCorpus";
import { untaughtInsiderTerms, wordCount } from "./fixtures/insiderTerms";

/**
 * The FAQ was rewritten on 2026-12-26 (Jordan: "plain language anyone could
 * understand", then "optimize the FAQ"). Its answers are shown on the FAQ
 * page, returned word for word by the home-page search when the question
 * matches, and sit in the prompt of both AI features. These hold the rewrite
 * in place: an answer a man who has never been can read, grouped the way he
 * would look for it.
 */

const entries = loadFaqEntries();
const FAQ_DIR = join("data", "content", "faq");
const aliasesOf = (slug: string): string[] => {
  const { data } = matter(readFileSync(join(FAQ_DIR, `${slug}.md`), "utf8"));
  return Array.isArray(data.aliases) ? data.aliases.filter((a): a is string => typeof a === "string") : [];
};

test("every entry loads with a question, an answer and a reader-facing group", () => {
  assert.ok(entries.length >= 45, `only ${entries.length} entries`);
  for (const e of entries) {
    assert.ok(e.question.trim() && e.answer.trim(), e.slug);
    assert.ok((FAQ_CATEGORIES as readonly string[]).includes(e.category), `${e.slug}: category "${e.category}"`);
  }
  for (const category of FAQ_CATEGORIES) {
    assert.ok(entries.some((e) => e.category === category), `no entry in "${category}"`);
  }
});

test("an answer uses no F3 word it does not explain", () => {
  const offenders: string[] = [];
  for (const e of entries) {
    const subject = [e.question, ...aliasesOf(e.slug)].join(" | ");
    const terms = untaughtInsiderTerms(e.answer, subject);
    if (terms.length > 0) offenders.push(`${e.slug}: ${terms.join(", ")}`);
  }
  assert.deepEqual(offenders, []);
});

test("a question outside the terms group is asked in plain words too", () => {
  const offenders = entries
    .filter((e) => e.category !== FAQ_TERMS_CATEGORY)
    .map((e) => [e.slug, untaughtInsiderTerms(e.question)] as const)
    .filter(([, terms]) => terms.length > 0)
    .map(([slug, terms]) => `${slug}: ${terms.join(", ")}`);
  assert.deepEqual(offenders, []);
});

test("answers are short", () => {
  const lengths = entries.map((e) => wordCount(e.answer));
  const longest = entries.filter((e) => wordCount(e.answer) > 60).map((e) => `${e.slug} (${wordCount(e.answer)})`);
  assert.deepEqual(longest, []);
  const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  assert.ok(mean <= 36, `mean answer is ${mean.toFixed(1)} words`);
});

test("answers carry no markdown, no dashes for punctuation and no clock times", () => {
  for (const e of entries) {
    const text = `${e.question} ${e.answer}`;
    assert.doesNotMatch(text, /[—–]|\s-\s|\*\*|__|\]\(|^#/m, `${e.slug}: punctuation or markdown`);
    // Start times come from the schedule, which changes. The FAQ does not.
    assert.doesNotMatch(text, /\b\d{1,2}:\d\d\b|\b0[4-8]\d\d\b|\b\d{1,2} ?[ap]\.?m\b/i, `${e.slug}: a clock time`);
    assert.doesNotMatch(text, /!/, `${e.slug}: an exclamation mark`);
  }
});

test("a page an answer names is a page in the menu", () => {
  const pages = new Set(flattenNav(NAV_ITEMS).map((l) => l.name));
  for (const e of entries) {
    for (const m of e.answer.matchAll(/\b((?:[A-Z][A-Za-z0-9]*)(?: [A-Z][A-Za-z0-9]*)*) page\b/g)) {
      const name = m[1].replace(/^The /, "");
      assert.ok(pages.has(name), `${e.slug} names "the ${name} page", which is not in the menu`);
    }
  }
});

test("page names in an answer become links", () => {
  assert.deepEqual(splitPageLinks("Pick a location on the Workouts page and show up."), [
    "Pick a location on the ",
    { text: "Workouts page", href: "/workouts" },
    " and show up.",
  ]);
  assert.deepEqual(splitPageLinks("See the F3 Terms page. Or the Contact page"), [
    "See the ",
    { text: "F3 Terms page", href: "/glossary" },
    ". Or the ",
    { text: "Contact page", href: "/contact" },
  ]);
  assert.deepEqual(splitPageLinks("No page named here."), ["No page named here."]);
  // "Workouts" alone is a word, not a link.
  assert.deepEqual(splitPageLinks("Workouts start on time."), ["Workouts start on time."]);
});

test("the full list reads in the order a newcomer asks: groups in order, the opening dozen first in each", () => {
  const groups = groupFaqEntries(entries, FEATURED_FAQ_SLUGS);
  assert.deepEqual(groups.map((g) => g.category), [...FAQ_CATEGORIES]);
  assert.equal(groups.reduce((n, g) => n + g.entries.length, 0), entries.length);
  assert.equal(groups.at(-1)?.category, FAQ_TERMS_CATEGORY, "term definitions come last");

  for (const g of groups) {
    const featured = g.entries.filter((e) => (FEATURED_FAQ_SLUGS as readonly string[]).includes(e.slug));
    // Featured entries lead their group, in the order the page opens on.
    assert.deepEqual(g.entries.slice(0, featured.length), featured, g.category);
    const order = featured.map((e) => (FEATURED_FAQ_SLUGS as readonly string[]).indexOf(e.slug));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), g.category);
    const rest = g.entries.slice(featured.length).map((e) => e.question);
    assert.deepEqual(rest, [...rest].sort((a, b) => a.localeCompare(b)), g.category);
  }
});

test("an entry filed under a group the list does not know still shows, after the known groups", () => {
  const stray = { slug: "x", question: "X?", answer: "Y.", category: "New to F3" };
  const groups = groupFaqEntries([...entries, stray], FEATURED_FAQ_SLUGS);
  assert.equal(groups.at(-1)?.category, "New to F3");
  assert.deepEqual(groups.at(-1)?.entries, [stray]);
});

test("the opening dozen start with the first workout and where to find one", () => {
  assert.equal(FEATURED_FAQ_SLUGS[0], "what-happens-at-my-first-workout");
  assert.ok((FEATURED_FAQ_SLUGS as readonly string[]).includes("how-do-i-find-a-workout"));
});

// ------------------------------------------------------------- search

test("the search has one FAQ, not two", () => {
  // data/faq.md was an older six-question copy. Both were indexed, so "do I
  // have to pay" listed the same answer twice, and the old copy still sent
  // people to a "Locations page" the site does not have.
  const docs = getStaticDocs();
  assert.deepEqual(docs.filter((d) => d.id.startsWith("page:faq-basics")).map((d) => d.id), []);
  const faqTitles = new Set(docs.filter((d) => d.kind === "faq").map((d) => d.title.toLowerCase()));
  const repeats = docs.filter((d) => d.kind !== "faq" && faqTitles.has(d.title.toLowerCase())).map((d) => d.id);
  assert.deepEqual(repeats, []);
});

test("what the knowledge base says to bring matches the FAQ and the New Here page", () => {
  const doc = readFileSync(join("data", "f3-first-workout.md"), "utf8");
  assert.doesNotMatch(doc, /kettlebell|\bmat\b/i, "a first-timer is not told to bring equipment");
  assert.match(doc, /water/i);
  assert.match(doc, /gloves/i);
});

test("the search answer is told to write for a man who has never been", () => {
  const req = buildSearchAnswerRequest({ query: "q", docs: [], persona: "", today: "Saturday, December 26, 2026" });
  const system = (req.system as { text: string }[]).map((b) => b.text).join("\n");
  assert.match(system, /never been/i);
  assert.match(system, /plain|everyday/i);
  assert.match(system, /show up/i, "says what to write in place of \"post\"");
  assert.doesNotMatch(system, /Use F3 terms when they fit/);
});

test("the assistant's voice file puts plain words first", () => {
  const voice = readFileSync(join("data", "assistant", "tone-voice.md"), "utf8");
  assert.match(voice, /plain words first/i);
  assert.doesNotMatch(voice, /Speak like a HIM/);
});

test("the example answers the assistant imitates are ones a newcomer can read", () => {
  // The old examples ended "Pick an AO on the Workouts page and post", so
  // every live answer ended that way too. A model copies its examples before
  // it follows its rules.
  const offenders: string[] = [];
  for (const file of ["tone-voice.md", "topic-boundary.md"]) {
    const text = readFileSync(join("data", "assistant", file), "utf8");
    const examples = [...text.matchAll(/\*\*User:\*\* (.+)\n\*\*Good:\*\* ([\s\S]*?)\n\*\*Bad:\*\*/g)];
    assert.ok(examples.length >= 3, `${file} has ${examples.length} examples`);
    for (const [, question, good] of examples) {
      const terms = untaughtInsiderTerms(good.replace(/\s+/g, " "), question);
      if (terms.length > 0) offenders.push(`${file} "${question}": ${terms.join(", ")}`);
      if (/\bI\b|\bI'm\b/.test(good)) offenders.push(`${file} "${question}": says "I", the voice is "we"`);
    }
    // The canned off-topic replies are imitated the same way.
    for (const [, line] of text.matchAll(/^- "([^"]+(?:\n  [^"]+)*)"$/gm)) {
      const terms = untaughtInsiderTerms(line.replace(/\s+/g, " "));
      if (terms.length > 0) offenders.push(`${file} reply "${line.slice(0, 40)}": ${terms.join(", ")}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("what the assistant says when it has no answer names pages the menu has", () => {
  // The glossary is "F3 Terms" in the menu, and a newcomer is not in Slack.
  for (const file of ["src/lib/assistant/claudeRequest.ts", "src/app/api/assistant/route.ts", "data/assistant/core-lexicon.md"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /Glossary pages?|ask in Slack/, file);
  }
});
