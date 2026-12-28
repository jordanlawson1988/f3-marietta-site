"use client";

import { useEffect, useMemo, useState } from "react";
import { lexiconEntries, exiconEntries, type GlossaryEntry } from "@/../data/f3Glossary";
import { searchGlossaryEntries } from "@/lib/searchGlossary";
import { useScrollToId } from "@/lib/useScrollToId";

type Tab = "all" | "lexicon" | "exicon";

const ALL_ENTRIES: GlossaryEntry[] = [...lexiconEntries, ...exiconEntries];
const EXERCISE_IDS = new Set(exiconEntries.map((e) => e.id));

const TABS: { id: Tab; label: string; entries: GlossaryEntry[] }[] = [
  { id: "all", label: "All", entries: ALL_ENTRIES },
  { id: "lexicon", label: "Terms", entries: lexiconEntries },
  { id: "exicon", label: "Exercises", entries: exiconEntries },
];

function firstLetter(term: string): string {
  const first = term.replace(/^[^A-Za-z0-9]/, "").charAt(0).toUpperCase();
  return /[0-9]/.test(first) ? "#" : first;
}

function groupByLetter(entries: GlossaryEntry[]): Record<string, GlossaryEntry[]> {
  const groups: Record<string, GlossaryEntry[]> = {};
  for (const entry of entries) {
    const letter = firstLetter(entry.term);
    if (!groups[letter]) groups[letter] = [];
    groups[letter].push(entry);
  }
  return groups;
}

function sortedLetters(groups: Record<string, unknown>): string[] {
  return Object.keys(groups).sort((a, b) => {
    if (a === "#") return 1;
    if (b === "#") return -1;
    return a.localeCompare(b);
  });
}

/**
 * The glossary, one letter at a time. It used to print all 1,690 terms at
 * once: 327 phone screens. A search looks across every letter.
 */
export function GlossaryList() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<Tab>("all");
  const [pickedLetter, setPickedLetter] = useState<string | null>(null);

  const baseEntries = TABS.find((t) => t.id === activeTab)!.entries;
  const isSearching = searchQuery.trim().length > 0;

  const matched = useMemo(
    () => (isSearching ? searchGlossaryEntries(baseEntries, searchQuery) : []),
    [searchQuery, baseEntries, isSearching],
  );

  const groups = useMemo(() => groupByLetter(baseEntries), [baseEntries]);
  const letters = useMemo(() => sortedLetters(groups), [groups]);
  // A letter that the current tab has no terms for falls back to the first.
  const letter = pickedLetter && groups[pickedLetter] ? pickedLetter : letters[0];

  // /glossary#merkin (from search results) opens that term's letter.
  const scrollToId = useScrollToId();
  useEffect(() => {
    const openFromHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const entry = id ? ALL_ENTRIES.find((e) => e.id === id) : undefined;
      if (!entry) return;
      setSearchQuery("");
      setActiveTab("all");
      setPickedLetter(firstLetter(entry.term));
      scrollToId(id);
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, [scrollToId]);

  const terms = (list: GlossaryEntry[]) => (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-5">
      {list.map((t) => (
        <div key={t.id} id={t.id} className="flex flex-col scroll-mt-28">
          <span className="font-display font-bold uppercase text-[22px] tracking-[-.01em]">
            {t.term}
            {/* Only where the two kinds are mixed does a term need its kind. */}
            {activeTab === "all" && EXERCISE_IDS.has(t.id) && (
              <span className="ml-2 align-middle font-mono font-normal text-[10px] tracking-[.15em] text-muted">Exercise</span>
            )}
          </span>
          <span className="mt-1 text-[14px] leading-[1.55] text-ink/80">{t.shortDescription}</span>
        </div>
      ))}
    </div>
  );

  return (
    <div>
      <div className="relative mb-6">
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
          placeholder="Search terms..."
          aria-label="Search terms"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full pl-9 pr-4 py-3 border border-line-soft bg-transparent font-mono text-[13px] tracking-[.05em] uppercase focus:outline-none focus:border-ink"
        />
      </div>

      <div className="flex gap-1 mb-6 border-b border-line-soft" role="group" aria-label="Kind of term">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            aria-pressed={activeTab === tab.id}
            className={`px-4 py-3 font-mono text-[11px] tracking-[.12em] uppercase transition-colors border-b-2 -mb-px ${
              activeTab === tab.id ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {tab.label} ({tab.entries.length})
          </button>
        ))}
      </div>

      {isSearching ? (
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
          <div className="py-6">
            <p className="font-mono text-[11px] tracking-[.1em] uppercase text-muted mb-8" data-testid="glossary-count">
              {matched.length} matched
            </p>
            {terms(matched)}
          </div>
        )
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Letter" data-testid="glossary-letters">
            {letters.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setPickedLetter(l)}
                aria-pressed={l === letter}
                aria-label={l === "#" ? "Numbers" : `Letter ${l}`}
                className={`h-11 w-11 border font-display font-bold text-[16px] transition-colors ${
                  l === letter ? "bg-ink text-bone border-ink" : "border-line-soft text-ink hover:border-ink"
                }`}
              >
                {l}
              </button>
            ))}
          </div>

          <div className="py-10" data-testid="glossary-letter">
            <h2 className="font-display font-bold uppercase text-steel text-[clamp(56px,8vw,96px)] leading-none">{letter}</h2>
            <div className="mt-8">{terms(groups[letter] ?? [])}</div>
          </div>
        </>
      )}
    </div>
  );
}
