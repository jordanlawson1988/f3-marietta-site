'use client';

import { useEffect, useState } from 'react';
import { SectionHead } from '@/components/ui/brand/SectionHead';
import { MonoTag } from '@/components/ui/brand/MonoTag';
import { AI_FEATURE_LABELS, AI_OUTCOME_LABELS, type AiFeature, type AiOutcome } from '@/lib/constants/aiUsage';
import type { AiUsageReport } from '@/lib/ai/usageReport';

const usd = (value: number) => (value < 0.01 && value > 0 ? '<$0.01' : `$${value.toFixed(2)}`);
const seconds = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toFixed(1)}s`);
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

/** What the budget line says, by which limit (if any) has the public features paused. */
const BUDGET_STATUS: Record<'month' | 'day' | 'open', string> = {
  month:
    'The month’s budget is spent: the search, the widget and the builder answer from the knowledge base and template drafts until the 1st.',
  day: 'Today’s share is spent: the search, the widget and the builder answer from the knowledge base and template drafts until spend over the last 24 hours drops back under it.',
  open: 'At either limit the search, the widget and the builder stop calling the model and answer from the knowledge base and template drafts.',
};

/**
 * What the AI features are doing: use and cost by feature, the questions the
 * knowledge base did not cover, recent questions and builder use. Read from
 * the AI usage log, which stores what was asked and never who asked.
 */
export default function AiUsagePage() {
  const [report, setReport] = useState<AiUsageReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/ai-usage', { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as AiUsageReport;
        if (!cancelled) setReport(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="p-6 max-w-[1320px] mx-auto">
      <SectionHead as="h1" eyebrow="§ Admin · AI" h2="AI Usage" align="left" />

      {failed && <p className="text-rust">The usage report could not be loaded. Try again in a minute.</p>}
      {!report && !failed && <p className="text-muted">Loading…</p>}

      {report && (
        <div className="space-y-12" data-testid="ai-usage-report">
          <section aria-labelledby="ai-budget">
            <h2 id="ai-budget" className="font-display font-bold uppercase text-[22px]">Spend this month</h2>
            <p className="mt-2 text-[17px]" data-testid="ai-budget-month">
              <span className="font-display font-bold text-[32px] text-steel">{usd(report.budget.monthSpentUsd)}</span>{' '}
              of a {usd(report.budget.monthLimitUsd)} monthly budget.
            </p>
            <p className="mt-1 text-[15px]" data-testid="ai-budget-day">
              Search, widget and builder, last 24 hours: {usd(report.budget.daySpentUsd)} of {usd(report.budget.dayLimitUsd)}.
            </p>
            <p className={`mt-1 text-[15px] ${report.budget.pausedBy ? 'text-rust' : 'text-muted'}`} data-testid="ai-budget-status">
              {BUDGET_STATUS[report.budget.pausedBy ?? 'open']}
            </p>
            <p className="mt-1 text-[13px] text-muted">
              This counts what the site itself spent. Calls made with the same key from anywhere else show only in the Anthropic
              console. The month resets at 00:00 UTC on the 1st, when the account&rsquo;s limit does.
            </p>
          </section>

          <section aria-labelledby="ai-features">
            <h2 id="ai-features" className="font-display font-bold uppercase text-[22px]">
              By feature, last {report.days} days · {usd(report.totalCostUsd)} estimated
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[15px]">
                <thead className="font-mono text-[11px] uppercase tracking-[.12em] text-muted">
                  <tr className="border-b border-line-soft">
                    <th scope="col" className="py-2 pr-4 font-normal">Feature</th>
                    <th scope="col" className="py-2 pr-4 font-normal text-right">Requests</th>
                    <th scope="col" className="py-2 pr-4 font-normal text-right">Not served</th>
                    <th scope="col" className="py-2 pr-4 font-normal text-right">Avg time</th>
                    <th scope="col" className="py-2 font-normal text-right">Est. cost</th>
                  </tr>
                </thead>
                <tbody>
                  {report.features.map((f) => (
                    <tr key={f.feature} className="border-b border-line-soft">
                      <th scope="row" className="py-2 pr-4 font-medium">{f.label}</th>
                      <td className="py-2 pr-4 text-right">{f.calls}</td>
                      <td className={`py-2 pr-4 text-right ${f.notServed > 0 ? 'text-rust' : 'text-muted'}`}>{f.notServed}</td>
                      <td className="py-2 pr-4 text-right text-muted">{seconds(f.avgMs)}</td>
                      <td className="py-2 text-right">{usd(f.costUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[13px] text-muted">
              Costs are estimates from list prices and token counts, not the invoice. &ldquo;Not served&rdquo; means the model failed and a
              template or an error was shown.
            </p>
          </section>

          <section aria-labelledby="ai-gaps">
            <h2 id="ai-gaps" className="font-display font-bold uppercase text-[22px]">Questions the knowledge base did not cover</h2>
            <p className="mt-1 text-[15px] text-muted">
              Asked in the home search and answered from general F3 knowledge. Each one is a candidate for a new FAQ entry.
            </p>
            {report.gaps.length === 0 ? (
              <p className="mt-3 text-[15px]">None in the last {report.days} days.</p>
            ) : (
              <ul className="mt-3 border-t border-line-soft">
                {report.gaps.map((g) => (
                  <li key={g.question} className="flex items-baseline justify-between gap-4 border-b border-line-soft py-2">
                    <span className="text-[15px]">{g.question}</span>
                    <MonoTag className="shrink-0">{g.asked > 1 ? `${g.asked} times · ` : ''}{when(g.lastAsked)}</MonoTag>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="ai-builder">
            <h2 id="ai-builder" className="font-display font-bold uppercase text-[22px]">Beatdown Builder drafts by AO, last {report.days} days</h2>
            {report.builder.length === 0 ? (
              <p className="mt-3 text-[15px]">No drafts in the last {report.days} days.</p>
            ) : (
              <ul className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-[15px]">
                {report.builder.map((b) => (
                  <li key={b.ao}>
                    <span className="font-display font-bold text-[22px] text-steel">{b.drafts}</span> {b.ao}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="ai-recent">
            <h2 id="ai-recent" className="font-display font-bold uppercase text-[22px]">Recent questions</h2>
            <p className="mt-1 text-[15px] text-muted">The question as typed. No name, address or account is stored with it.</p>
            {report.recent.length === 0 ? (
              <p className="mt-3 text-[15px]">No questions yet.</p>
            ) : (
              <ul className="mt-3 border-t border-line-soft">
                {report.recent.map((r, i) => (
                  <li key={`${r.at}-${i}`} className="border-b border-line-soft py-2">
                    <div className="text-[15px]">{r.question}</div>
                    <MonoTag className="mt-0.5 block">
                      {when(r.at)} · {AI_FEATURE_LABELS[r.feature as AiFeature] ?? r.feature} ·{' '}
                      {AI_OUTCOME_LABELS[r.outcome as AiOutcome] ?? r.outcome}
                    </MonoTag>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
