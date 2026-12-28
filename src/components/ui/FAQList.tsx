"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { FAQ_TERMS_CATEGORY } from "@/lib/constants/faqCategories";
import { splitPageLinks } from "@/lib/faq/pageLinks";
import type { FAQEntry, FaqGroup } from "@/lib/faq/types";
import { useScrollToId } from "@/lib/useScrollToId";

type Props = {
  entries: FAQEntry[];
  /** The full list as "show all" lays it out (groupFaqEntries). */
  groups: FaqGroup[];
  /** Slugs the page opens on, in order. The rest show on search or "show all". */
  featured?: readonly string[];
};

export function FAQList({ entries, groups, featured = [] }: Props) {
  const [searchQuery, setSearchQuery] = useState("");
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const featuredEntries = useMemo(
    () => featured.map((slug) => entries.find((e) => e.slug === slug)).filter((e): e is FAQEntry => Boolean(e)),
    [featured, entries],
  );

  const query = searchQuery.trim().toLowerCase();
  const matched = useMemo(
    () => (query ? entries.filter((e) => e.question.toLowerCase().includes(query) || e.answer.toLowerCase().includes(query)) : []),
    [query, entries],
  );

  const everything = showAll || featuredEntries.length === 0;

  const toggle = (slug: string) => setOpenSlug((prev) => (prev === slug ? null : slug));

  // /faq#what-should-i-wear (from search results) opens that answer, whether
  // or not it is one of the questions the page opens on.
  const scrollToId = useScrollToId();
  useEffect(() => {
    const openFromHash = () => {
      const slug = decodeURIComponent(window.location.hash.slice(1));
      if (!slug || !entries.some((e) => e.slug === slug)) return;
      setSearchQuery("");
      if (!featured.includes(slug)) setShowAll(true);
      setOpenSlug(slug);
      scrollToId(slug);
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, [entries, featured, scrollToId]);

  const rows = (list: FAQEntry[]) => (
    <div className="border-t border-line-soft">
      {list.map((faq) => {
        const isOpen = openSlug === faq.slug;
        return (
          <div key={faq.slug} id={faq.slug} className="border-b border-line-soft scroll-mt-28">
            <button
              type="button"
              onClick={() => toggle(faq.slug)}
              className="w-full flex items-center justify-between gap-4 py-5 text-left group"
              aria-expanded={isOpen}
            >
              <span className="font-display font-bold uppercase text-[16px] sm:text-[18px] tracking-[-.01em] group-hover:text-steel transition-colors">
                {faq.question}
              </span>
              <span
                className={`shrink-0 font-mono text-[18px] text-muted transition-transform duration-200 ${isOpen ? "rotate-45" : ""}`}
                aria-hidden="true"
              >
                +
              </span>
            </button>
            {/* In the page either way, hidden while shut: a screen reader
                then reads only the answers a sighted reader has opened. */}
            <p hidden={!isOpen} className="pb-5 text-[15px] leading-[1.65] text-ink/80 max-w-2xl" data-testid="faq-answer">
              {splitPageLinks(faq.answer).map((part, i) =>
                typeof part === "string" ? (
                  part
                ) : (
                  <Link key={i} href={part.href} className="text-steel underline underline-offset-4 hover:text-ink">
                    {part.text}
                  </Link>
                ),
              )}
            </p>
          </div>
        );
      })}
    </div>
  );

  return (
    <div data-testid="faq-list">
      <div className="relative mb-8">
        <svg
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          type="search"
          placeholder={`Search all ${entries.length} questions`}
          aria-label={`Search all ${entries.length} questions`}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full pl-9 pr-4 py-3 border border-line-soft bg-transparent font-mono text-[13px] tracking-[.05em] uppercase focus:outline-none focus:border-ink"
        />
      </div>

      {query ? (
        matched.length === 0 ? (
          <div className="py-16 text-center">
            <p className="font-mono text-[13px] tracking-[.05em] uppercase text-muted">
              No results for &ldquo;{searchQuery}&rdquo;
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-4 font-mono text-[11px] tracking-[.1em] uppercase text-ink underline underline-offset-4"
            >
              Clear search
            </button>
          </div>
        ) : (
          <>
            <p className="font-mono text-[11px] tracking-[.1em] uppercase text-muted mb-4" data-testid="faq-count">
              {matched.length} matched
            </p>
            {rows(matched)}
          </>
        )
      ) : everything ? (
        groups.map((group) => (
          <section key={group.category} className="mb-12" data-testid="faq-group">
            <h2 className="font-mono text-[11px] tracking-[.15em] uppercase text-muted mb-4">{group.category}</h2>
            {rows(group.entries)}
            {group.category === FAQ_TERMS_CATEGORY && (
              <Link
                href="/glossary"
                className="mt-5 inline-flex min-h-[44px] items-center font-mono text-[11px] tracking-[.15em] uppercase text-ink underline underline-offset-4 hover:text-steel"
              >
                All F3 terms &rarr;
              </Link>
            )}
          </section>
        ))
      ) : (
        rows(featuredEntries)
      )}

      {!query && featuredEntries.length > 0 && (
        <div className="mt-10 flex justify-center">
          <button
            type="button"
            onClick={() => setShowAll((all) => !all)}
            aria-expanded={showAll}
            className="min-h-[44px] px-5 border border-line-soft font-mono text-[11px] tracking-[.15em] uppercase text-ink hover:border-ink transition-colors"
          >
            {showAll ? "Show fewer questions" : `Show all ${entries.length} questions`}
          </button>
        </div>
      )}
    </div>
  );
}
