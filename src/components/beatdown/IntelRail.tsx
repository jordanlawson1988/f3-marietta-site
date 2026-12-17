'use client';

import { useState } from 'react';
import Link from 'next/link';
import { USAGE_WINDOW_LABEL } from '@/types/beatdown';
import type { BeatdownIntel, IntelConfidence, UsageSummary } from '@/types/beatdown';

/** Rows shown before the Q expands the list. The audit page shows all of them. */
const RAIL_USAGE_ROWS = 10;

interface Props {
  intel: BeatdownIntel | null;
  loading: boolean;
  error: string | null;
}

const CONFIDENCE: Record<IntelConfidence, { label: string; className: string }> = {
  strong: { label: 'Strong history', className: 'text-steel-light border-steel/50' },
  thin: { label: 'Thin history', className: 'text-brass border-brass/50' },
  // Olive reads at 2.73:1 on ink — and region-wide is the neutral case
  // anyway, so it takes neutral bone rather than an accent.
  region: { label: 'Region-wide', className: 'text-bone/80 border-bone/40' },
};

/**
 * What the region already knows, shown before the Q commits to anything. The
 * usage list is informational: it shows what ran over the last six weeks and
 * what has not, and nothing on it is withheld from the draft.
 */
export default function IntelRail({ intel, loading, error }: Props) {
  const [showSources, setShowSources] = useState(false);
  const [showAllUsage, setShowAllUsage] = useState(false);
  // Reset the expanded list when the Q switches AO, adjusting state during
  // render rather than in an effect.
  const [usageScope, setUsageScope] = useState(intel?.usage.scope_label ?? null);
  const scopeKey = intel?.usage.scope_label ?? null;
  if (scopeKey !== usageScope) {
    setUsageScope(scopeKey);
    setShowAllUsage(false);
  }
  // Collapsed on phones, always open from lg up. Driven by a class rather than
  // a viewport check so there is nothing to mismatch on hydration.
  const [expanded, setExpanded] = useState(false);

  return (
    <aside className="border-[1.5px] border-ink bg-ink text-bone" aria-label="Archive intel">
      <header className="border-b border-bone/20 px-6 py-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display font-bold uppercase tracking-[.02em] text-[20px] text-bone">
            The Intel
          </h2>
          {intel && (
            <span
              className={`inline-flex items-center border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[.18em] ${CONFIDENCE[intel.confidence].className}`}
            >
              {CONFIDENCE[intel.confidence].label}
            </span>
          )}
        </div>
        <p className="mt-2 font-mono text-[10px] uppercase tracking-[.16em] text-bone/70">
          {loading ? 'Reading the archive…' : scopeLine(intel)}
        </p>
        {intel?.knowledge_stale && (
          <p className="mt-3 border border-brass/40 px-3 py-2 text-[13px] leading-snug text-brass">
            Archive analysis v{intel.knowledge_version} is past its freshness window, so generation
            has dropped it. Drafts are running on raw backblasts until the reconcile cron catches up.
          </p>
        )}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-3 min-h-[44px] w-full border border-bone/25 font-mono text-[10px] uppercase tracking-[.18em] text-bone/70 hover:border-steel hover:text-steel-light lg:hidden"
        >
          {expanded ? 'Hide the intel' : summaryLine(intel)}
        </button>
      </header>

      {/* Outside the collapse: on a phone the drawer starts shut, and a Q who
          cannot see why the rail is empty has no way to know the archive is
          down rather than simply quiet. */}
      {error && (
        <p className="px-6 py-5 text-[14px] leading-relaxed text-bone/70">
          {error} You can still generate — the draft just won&apos;t be steered by the archive.
        </p>
      )}

      <div className={`${expanded ? 'block' : 'hidden'} lg:block`}>
      {!error && !loading && intel && (
        <>
          {intel.ao_intel ? (
            <section className="border-b border-bone/20 px-6 py-5">
              <TagBlock label="AO signature" items={intel.ao_intel.top_exercises} />
              <TagBlock label="Common formats" items={intel.ao_intel.common_formats} />
              <TagBlock label="Crowd pleasers" items={intel.ao_intel.crowd_pleasers ?? []} />
              <TagBlock label="Recent trends" items={intel.ao_intel.recent_trends ?? []} />
              {intel.ao_intel.voice_samples.length > 0 && (
                <div className="mt-4">
                  <p className="font-mono text-[10px] uppercase tracking-[.2em] text-steel-light">
                    {'// How this AO writes'}
                  </p>
                  {intel.ao_intel.voice_samples.slice(0, 2).map((v) => (
                    <p key={v} className="mt-2 font-serif text-[16px] italic leading-snug text-bone/85">
                      &ldquo;{v}&rdquo;
                    </p>
                  ))}
                </div>
              )}
            </section>
          ) : (
            <p className="border-b border-bone/20 px-6 py-5 text-[14px] leading-relaxed text-bone/75">
              {intel.ao_display_name
                ? `No intel block for ${intel.ao_display_name} yet — the archive analysis found too little to summarize. Formats and voice come from the region-wide document.`
                : 'No AO selected, so the draft gets no terrain, landmarks, or local voice. Pick one and this fills in.'}
            </p>
          )}

          <section className="px-6 py-5">
            <UsageList
              usage={intel.usage}
              showAll={showAllUsage}
              onToggleShowAll={() => setShowAllUsage((v) => !v)}
            />

            {intel.sources.length > 0 && (
              <div className="mt-5 border-t border-bone/20 pt-4">
                <button
                  type="button"
                  onClick={() => setShowSources((v) => !v)}
                  aria-expanded={showSources}
                  className="min-h-[44px] w-full text-left font-mono text-[10px] uppercase tracking-[.18em] text-bone/70 hover:text-steel-light"
                >
                  {showSources ? '− Hide' : '+ Show'} the {intel.sources.length} backblast
                  {intel.sources.length === 1 ? '' : 's'} it read
                </button>
                {showSources && (
                  <ul className="pb-2">
                    {intel.sources.map((s, i) => (
                      <li
                        key={`${s.event_date ?? 'x'}-${i}`}
                        className="grid grid-cols-[72px_1fr] gap-3 border-b border-bone/10 py-2"
                      >
                        <span className="font-mono text-[10px] tracking-[.1em] text-bone/70">
                          {formatDate(s.event_date)}
                        </span>
                        <span className="text-[13px] leading-snug text-bone/80">
                          {s.title || 'Untitled backblast'}
                          {s.q_name && <span className="text-steel-light"> · {s.q_name}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </>
      )}

      {!loading && !error && intel && (
        <div className="border-t border-bone/20 px-6 py-4">
          <Link
            href="/beatdown-builder/ledger"
            className="inline-flex min-h-[44px] items-center font-mono text-[10px] uppercase tracking-[.18em] text-bone/70 no-underline hover:text-steel-light"
          >
            Open the full usage view →
          </Link>
        </div>
      )}

      {loading && (
        <div className="px-6 py-8" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="mb-3 h-3 animate-pulse bg-bone/10" style={{ width: `${90 - i * 15}%` }} />
          ))}
        </div>
      )}
      </div>
    </aside>
  );
}

function summaryLine(intel: BeatdownIntel | null): string {
  if (!intel) return 'Show the intel';
  return `${intel.usage.backblasts} backblasts · ${intel.usage.entries.length} exercises · show`;
}

function scopeLine(intel: BeatdownIntel | null): string {
  if (!intel) return 'Pick an AO to see what the region knows';
  const where = intel.ao_display_name ?? 'Region-wide';
  return `${where} · ${intel.sources.length} read · ${intel.on_file} on file`;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function TagBlock({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mb-4 last:mb-0">
      <p className="font-mono text-[10px] uppercase tracking-[.2em] text-steel-light">{`// ${label}`}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {items.map((item) => (
          <span key={item} className="border border-bone/25 px-2 py-1 text-[12px] leading-snug text-bone/85">
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Exercise usage over the last six weeks, most used to least used, then the
 * exercises worth a try that have not run. Informational only.
 */
function UsageList({
  usage,
  showAll,
  onToggleShowAll,
}: {
  usage: UsageSummary;
  showAll: boolean;
  onToggleShowAll: () => void;
}) {
  const rows = showAll ? usage.entries : usage.entries.slice(0, RAIL_USAGE_ROWS);
  const hidden = usage.entries.length - rows.length;

  return (
    <>
      <p className="font-mono text-[10px] uppercase tracking-[.2em] text-steel-light">
        {`// Exercise usage · ${USAGE_WINDOW_LABEL}`}
      </p>
      <p className="mt-2 font-mono text-[10px] uppercase tracking-[.14em] text-bone/70">
        {usage.scope_label} · {usage.backblasts} backblast
        {usage.backblasts === 1 ? '' : 's'}
      </p>
      {usage.fell_back_to_region && usage.requested_ao && (
        <p className="mt-3 border border-brass/40 px-3 py-2 text-[13px] leading-snug text-brass">
          No backblasts at {usage.requested_ao} in the {USAGE_WINDOW_LABEL}, so this is region-wide.
        </p>
      )}

      {usage.entries.length === 0 ? (
        <p className="mt-3 text-[14px] leading-relaxed text-bone/75">
          No Exicon exercises matched the backblasts in the {USAGE_WINDOW_LABEL}.
        </p>
      ) : (
        <>
          <p className="mt-2 mb-3 text-[13px] leading-snug text-bone/70">
            Most used to least used. Nothing here is off limits; it just shows what has been running.
          </p>
          <ul id="usage-list">
            {rows.map((row) => (
              <li
                key={row.term}
                className="grid min-h-[40px] grid-cols-[1fr_auto] items-center gap-3 border-b border-bone/10"
              >
                <span className="text-[14px] text-bone">{row.term}</span>
                <span className="font-mono text-[11px] tracking-[.1em] text-bone/70">
                  {row.used} of {usage.backblasts}
                </span>
              </li>
            ))}
          </ul>
          {(hidden > 0 || showAll) && usage.entries.length > RAIL_USAGE_ROWS && (
            <button
              type="button"
              onClick={onToggleShowAll}
              aria-expanded={showAll}
              aria-controls="usage-list"
              className="min-h-[44px] w-full text-left font-mono text-[10px] uppercase tracking-[.18em] text-bone/70 hover:text-steel-light"
            >
              {showAll ? '− Show fewer' : `+ Show all ${usage.entries.length} exercises`}
            </button>
          )}
        </>
      )}

      {usage.worth_a_try.length > 0 && (
        <div className="mt-5 border-t border-bone/20 pt-4">
          <p className="font-mono text-[10px] uppercase tracking-[.2em] text-steel-light">
            {'// Worth a try'}
          </p>
          <p className="mt-2 mb-2 text-[13px] leading-snug text-bone/70">
            Not run in the {USAGE_WINDOW_LABEL}. The builder is nudged to work a few of these in.
          </p>
          <ul>
            {usage.worth_a_try.map((w) => (
              <li key={w.term} className="border-b border-bone/10 py-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[14px] text-bone">{w.term}</span>
                  <span className="font-mono text-[9px] uppercase tracking-[.16em] text-bone/70">
                    {w.basis === 'dormant' ? 'Earlier favorite' : 'Not logged'}
                  </span>
                </div>
                {w.description && (
                  <p className="mt-1 text-[12px] leading-snug text-bone/70">{w.description}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
