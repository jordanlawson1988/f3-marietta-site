import { test } from "node:test";
import { strict as assert } from "node:assert";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { CONTACT_EMAIL } from "../src/lib/constants/contact";

const page = readFileSync("src/app/contact/page.tsx", "utf8");

/** Addresses on the site's own domain that are not mailboxes shown to visitors. */
const NOT_A_PUBLIC_MAILBOX = [
  "admin@f3marietta.com", // admin sign-in placeholder
];

function filesUnder(dir: string, exts: string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return filesUnder(full, exts);
    return exts.some((ext) => name.endsWith(ext)) ? [full] : [];
  });
}

test("the region has one contact address", () => {
  // Jordan, 2026-12-25: the region's mailbox is the Gmail account. The
  // hello@/fng@/press@ addresses the page used to show were never set up.
  assert.equal(CONTACT_EMAIL, "f3marietta@gmail.com");
});

test("the contact page shows that address and writes none of its own", () => {
  assert.match(page, /CONTACT_EMAIL/);
  assert.doesNotMatch(page, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
});

test("the contact page lists the address once", () => {
  // Three cards with the same address would be the same line three times.
  assert.doesNotMatch(page, /CONTACTS\.map/);
});

test("no page, component or knowledge file shows a mailbox on a domain we do not receive mail at", () => {
  const files = [
    ...filesUnder("src/app", [".ts", ".tsx"]),
    ...filesUnder("src/components", [".ts", ".tsx"]),
    ...filesUnder("data", [".ts", ".md", ".json"]),
  ];
  const offenders: string[] = [];
  for (const file of files) {
    const found = readFileSync(file, "utf8").match(/[\w.+-]+@f3marietta\.com/gi) ?? [];
    for (const address of found) {
      if (!NOT_A_PUBLIC_MAILBOX.includes(address.toLowerCase())) offenders.push(`${file}: ${address}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("the FAQ that tells people how to reach a leader gives the same address", () => {
  const faq = readFileSync("data/content/faq/is-there-a-leader-i-can-talk-to.md", "utf8");
  assert.ok(faq.includes(CONTACT_EMAIL), "the leader FAQ should name the region's contact address");
});

test("the message form opens the visitor's mail app; the site has no sender of its own", () => {
  // Jordan, 2026-12-25: the mailto form is how it should work. The server-side
  // sender (an unused form component, an API route and the Resend package)
  // posted to a Google Groups address nobody chose and was reachable by
  // anyone who knew the URL.
  assert.equal(existsSync("src/app/contact/ContactForm.tsx"), false);
  assert.equal(existsSync("src/app/api/contact/route.ts"), false);
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies: Record<string, string> };
  assert.equal("resend" in pkg.dependencies, false);
  assert.match(page, /action=\{`mailto:\$\{CONTACT_EMAIL\}`\}/);
});
