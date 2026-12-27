"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { ArrowRight, Loader2, Search } from "lucide-react";
import { MonoTag } from "@/components/ui/brand/MonoTag";
import {
  MAX_SEARCH_QUERY_LENGTH,
  SEARCH_EXAMPLES,
  SEARCH_SOURCE_LABELS,
  type AnswerBasis,
} from "@/lib/constants/searchSources";
import type { SearchAnswerResponse, SearchHit, SearchResponse } from "@/lib/search/types";

type Status = "idle" | "loading" | "done" | "error";

const BASIS_LABEL: Record<AnswerBasis, string> = {
  knowledge: "From the F3 Marietta knowledge base",
  general: "General F3 guidance · not in our knowledge base",
  off_topic: "Outside F3",
};

const ANSWER_ERRORS: Record<number, string> = {
  429: "That's a lot of questions in a minute. Give it a moment and ask again.",
};
const ANSWER_UNAVAILABLE = "The AI answer isn't available right now. The results below come straight from the knowledge base.";

/** A site path in an answer ("see /workouts"), turned into a link. */
const SITE_PATH = /(?<=^|[\s(])(\/[a-z][a-z0-9-]*(?:\/[a-z0-9-]+)*(?:#[a-z0-9-]+)?)/g;

function AnswerText({ text }: { text: string }) {
  const parts = text.split(SITE_PATH);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <Link key={i} href={part} className="text-steel underline">
            {part}
          </Link>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** How many results show under the answer. */
const RESULT_COUNT = 6;

/**
 * "Ask F3 Marietta": the home-page search. Knowledge-base results come back
 * at once from /api/search; the AI answer (Claude, grounded in those results,
 * or general F3 knowledge when they don't cover it) follows from
 * /api/search/answer.
 */
export function AskSection() {
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [hitsStatus, setHitsStatus] = useState<Status>("idle");
  const [answer, setAnswer] = useState<SearchAnswerResponse | null>(null);
  const [answerStatus, setAnswerStatus] = useState<Status>("idle");
  const [answerError, setAnswerError] = useState("");
  const inflight = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function ask(raw: string) {
    const q = raw.trim().slice(0, MAX_SEARCH_QUERY_LENGTH);
    if (!q) return;

    // A newer question wins: drop the replies to the previous one.
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;

    setAsked(q);
    setHits([]);
    setHitsStatus("loading");
    setAnswer(null);
    setAnswerStatus("loading");
    setAnswerError("");

    const results = fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as SearchResponse;
        setHits(data.hits);
        setHitsStatus("done");
      })
      .catch((err) => {
        if (!controller.signal.aborted) setHitsStatus("error");
        void err;
      });

    const ai = fetch("/api/search/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q }),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          setAnswerError(ANSWER_ERRORS[res.status] ?? ANSWER_UNAVAILABLE);
          setAnswerStatus("error");
          return;
        }
        setAnswer((await res.json()) as SearchAnswerResponse);
        setAnswerStatus("done");
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setAnswerError(ANSWER_UNAVAILABLE);
        setAnswerStatus("error");
      });

    await Promise.all([results, ai]);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(query);
  }

  function onExample(example: string) {
    setQuery(example);
    void ask(example);
    inputRef.current?.focus();
  }

  const offTopic = answer?.basis === "off_topic";
  const cited = new Set(answer?.sources.map((s) => s.id) ?? []);
  // The answer can rest on an FAQ entry the keyword search did not find
  // ("are ladies allowed" has no word in common with "Is F3 for women too?").
  // Those lead the list, so what is cited is always among the results.
  const citedOnly = answer?.sources.filter((s) => !hits.some((h) => h.id === s.id)) ?? [];
  const shownHits = offTopic ? [] : [...citedOnly, ...hits].slice(0, RESULT_COUNT);
  const busy = hitsStatus === "loading" || answerStatus === "loading";

  return (
    <section id="ask" aria-labelledby="ask-heading" className="relative bg-bone-2 border-b border-line-soft py-16 md:py-20">
      <div className="max-w-[1320px] mx-auto px-7 grid grid-cols-1 lg:grid-cols-[1fr_2fr] gap-10 lg:gap-16">
        <div>
          <h2
            id="ask-heading"
            className="font-display font-bold uppercase leading-[.9] text-[clamp(38px,5vw,64px)] tracking-[-.01em] text-ink"
          >
            Got a<br />question?
          </h2>
        </div>

        <div className="min-w-0">
          <form role="search" onSubmit={onSubmit} className="flex flex-col sm:flex-row gap-3">
            <label htmlFor="ask-input" className="sr-only">
              Ask a question about F3 Marietta
            </label>
            <div className="relative flex-1">
              <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-muted" />
              <input
                ref={inputRef}
                id="ask-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                maxLength={MAX_SEARCH_QUERY_LENGTH}
                placeholder="Ask anything about F3 Marietta…"
                autoComplete="off"
                enterKeyHint="search"
                className="w-full h-14 pl-12 pr-4 bg-bone border-[1.5px] border-ink/80 text-[17px] text-ink placeholder:text-muted focus:outline-none focus:border-steel focus:ring-2 focus:ring-steel/30"
              />
            </div>
            <button
              type="submit"
              disabled={!query.trim() || busy}
              className="h-14 inline-flex items-center justify-center gap-2.5 px-7 bg-steel text-bone border-[1.5px] border-steel font-display font-semibold uppercase tracking-[.1em] text-[15px] clip-chamfer transition-colors hover:bg-steel-2 hover:border-steel-2 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel"
            >
              {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : null}
              Ask
              {!busy ? <ArrowRight aria-hidden="true" className="h-4 w-4" /> : null}
            </button>
          </form>

          {/* The answer goes where the question was asked: straight under the
              search box. The examples and the note move below it. */}
          {asked && (
            <div className="mt-5" data-testid="ask-results">
              <div aria-live="polite" aria-busy={answerStatus === "loading"}>
                {answerStatus === "loading" && (
                  <div className="border border-line-soft bg-bone p-6" data-testid="ask-answer-loading">
                    <MonoTag variant="steel">Answering…</MonoTag>
                    <div className="mt-4 space-y-2.5" aria-hidden="true">
                      <div className="h-3.5 w-11/12 bg-bone-3 animate-pulse" />
                      <div className="h-3.5 w-10/12 bg-bone-3 animate-pulse" />
                      <div className="h-3.5 w-7/12 bg-bone-3 animate-pulse" />
                    </div>
                  </div>
                )}

                {answerStatus === "done" && answer && (
                  <article className="border-[1.5px] border-ink/80 bg-bone p-6" data-testid="ask-answer" data-basis={answer.basis}>
                    <MonoTag variant={answer.basis === "knowledge" ? "steel" : "muted"}>{BASIS_LABEL[answer.basis]}</MonoTag>
                    <p className="mt-3 text-[17px] leading-[1.65] text-ink whitespace-pre-line"><AnswerText text={answer.answer} /></p>
                    {answer.sources.length > 0 && (
                      <ul className="mt-4 flex flex-wrap gap-2" aria-label="Sources">
                        {answer.sources.map((s) =>
                          s.url ? (
                            <li key={s.id}>
                              <Link
                                href={s.url}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-line-soft text-[13px] text-steel hover:border-steel"
                              >
                                <span className="font-mono text-[10px] tracking-[.12em] uppercase text-muted">{SEARCH_SOURCE_LABELS[s.kind]}</span>
                                {s.title}
                              </Link>
                            </li>
                          ) : (
                            <li key={s.id} className="px-2.5 py-1.5 border border-line-soft text-[13px] text-ink/70">
                              <span className="font-mono text-[10px] tracking-[.12em] uppercase text-muted mr-1.5">{SEARCH_SOURCE_LABELS[s.kind]}</span>
                              {s.title}
                            </li>
                          ),
                        )}
                      </ul>
                    )}
                    {answer.model && (
                      <p className="mt-4 font-mono text-[10px] tracking-[.12em] uppercase text-muted">
                        AI answer by Claude · check times on the <Link href="/workouts" className="underline hover:text-steel">Workouts page</Link>
                      </p>
                    )}
                  </article>
                )}

                {answerStatus === "error" && (
                  <p className="border border-line-soft bg-bone p-5 text-[15px] text-ink/80" data-testid="ask-answer-error">
                    {answerError}
                  </p>
                )}
              </div>

              {!offTopic && (
                <div className="mt-8">
                  <MonoTag>Knowledge base results{asked ? ` for “${asked}”` : ""}</MonoTag>
                  {hitsStatus === "loading" && (
                    <ul className="mt-3 border-t border-line-soft" aria-hidden="true">
                      {[0, 1, 2].map((i) => (
                        <li key={i} className="py-4 border-b border-line-soft">
                          <div className="h-4 w-1/3 bg-bone-3 animate-pulse" />
                          <div className="mt-2 h-3 w-5/6 bg-bone-3 animate-pulse" />
                        </li>
                      ))}
                    </ul>
                  )}
                  {hitsStatus === "error" && (
                    <p className="mt-3 text-[15px] text-ink/70">Search is unavailable right now. Try the FAQ or the Glossary.</p>
                  )}
                  {hitsStatus === "done" && shownHits.length === 0 && (
                    <p className="mt-3 text-[15px] text-ink/70">
                      Nothing in the knowledge base matched. Try other words, or browse the{" "}
                      <Link href="/faq" className="text-steel underline">FAQ</Link> and{" "}
                      <Link href="/glossary" className="text-steel underline">Glossary</Link>.
                    </p>
                  )}
                  {hitsStatus === "done" && shownHits.length > 0 && (
                    <ul className="mt-3 border-t border-line-soft" data-testid="ask-hit-list">
                      {shownHits.map((h) => (
                        <li key={h.id} className="border-b border-line-soft">
                          {h.url ? (
                            <Link href={h.url} className="group block py-4 hover:bg-bone/60 -mx-2 px-2" data-testid="ask-hit">
                              <HitBody hit={h} cited={cited.has(h.id)} />
                            </Link>
                          ) : (
                            <div className="py-4" data-testid="ask-hit">
                              <HitBody hit={h} cited={cited.has(h.id)} />
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          <div className={`${asked ? "mt-10" : "mt-4"} flex flex-wrap gap-2`} aria-label="Example questions">
            {SEARCH_EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => onExample(example)}
                disabled={busy}
                className="min-h-[44px] px-3.5 py-2 border border-line-soft bg-bone text-[14px] text-ink/80 hover:border-steel hover:text-steel transition-colors disabled:opacity-50 text-left"
              >
                {example}
              </button>
            ))}
          </div>
          {/* The one line of explanation: where answers come from, and that
              the question is kept. The examples above it show what to ask. */}
          <p className="mt-4 text-[13px] leading-[1.5] text-muted" data-testid="ask-note">
            Answers come from our FAQ, schedule and backblasts, with AI for the rest. Questions are saved without your name.
          </p>
        </div>
      </div>
    </section>
  );
}

function HitBody({ hit, cited }: { hit: SearchHit; cited: boolean }) {
  return (
    <>
      <div className="flex items-center gap-2.5">
        <span className="font-mono text-[10px] tracking-[.14em] uppercase text-muted">{SEARCH_SOURCE_LABELS[hit.kind]}</span>
        {cited && <span className="font-mono text-[10px] tracking-[.14em] uppercase text-olive">· Cited</span>}
      </div>
      <div className="mt-1 font-display font-semibold uppercase tracking-[.02em] text-[17px] text-ink group-hover:text-steel">
        {hit.title}
      </div>
      {hit.snippet && <p className="mt-1 text-[14px] leading-[1.55] text-ink/70 line-clamp-2">{hit.snippet}</p>}
    </>
  );
}
