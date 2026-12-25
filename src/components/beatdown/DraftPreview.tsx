'use client';

import type { PartialBeatdownDraft } from '@/lib/beatdown/partialDraft';
import type { BeatdownExerciseItem } from '@/types/beatdown';
import SourceTag from './SourceTag';

type Writing = 'header' | 'cot' | 'warmup' | 'thang';

/** The model writes the header, then the COT, the warm-up and last the Thang. */
function nowWriting(draft: PartialBeatdownDraft): Writing {
  if (draft.thang) return 'thang';
  if (draft.warmup) return 'warmup';
  if (draft.cot) return 'cot';
  return 'header';
}

const STATUS: Record<Writing, string> = {
  header: 'Naming the beatdown…',
  cot: 'Writing the Circle of Trust…',
  warmup: 'Writing the warm-up…',
  thang: 'Writing the Thang…',
};

/**
 * The draft as it is being written: the same order and look as the finished
 * beatdown, read-only, filling in as each line arrives. It is replaced by the
 * editable draft once the reply has been checked.
 */
export default function DraftPreview({ draft }: { draft: PartialBeatdownDraft }) {
  const writing = nowWriting(draft);

  return (
    <section className="mt-4 space-y-4" data-testid="draft-preview" aria-label="Draft in progress">
      <header className="border-[1.5px] border-ink bg-ink px-5 py-6 text-bone md:px-8">
        <p role="status" className="font-mono text-[10px] uppercase tracking-[.2em] text-steel-light">
          {STATUS[writing]}
        </p>
        <h2 className="mt-3 font-display text-[32px] md:text-[42px] font-bold uppercase leading-[.94] tracking-[-.01em] text-bone">
          {draft.title ?? <Pending className="h-9 w-2/3 bg-bone/15" />}
        </h2>
        {draft.summary ? (
          <p className="mt-2 text-[15px] leading-relaxed text-bone/80">{draft.summary}</p>
        ) : (
          <Pending className="mt-3 h-4 w-5/6 bg-bone/15" />
        )}
      </header>

      <PreviewSection label="Warm-up" active={writing === 'warmup'} started={Boolean(draft.warmup)}>
        <Items items={draft.warmup ?? []} />
      </PreviewSection>

      <PreviewSection label="The Thang" active={writing === 'thang'} started={Boolean(draft.thang || draft.format_note)}>
        {draft.format_note && <p className="mt-1 italic text-sm text-muted">{draft.format_note}</p>}
        <Items items={draft.thang ?? []} />
      </PreviewSection>

      <PreviewSection label="COT" active={writing === 'cot'} started={Boolean(draft.cot)}>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {(draft.cot ?? []).map((point, i) => (
            <li key={i} className="text-[15px] leading-relaxed">{point}</li>
          ))}
        </ul>
      </PreviewSection>
    </section>
  );
}

function Pending({ className }: { className: string }) {
  return <span aria-hidden="true" className={`block animate-pulse ${className}`} />;
}

function PreviewSection({
  label,
  active,
  started,
  children,
}: {
  label: string;
  active: boolean;
  started: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-md border border-line-soft bg-bone-2 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-widest text-steel">{label}</h3>
        {active && <span className="font-mono text-[10px] uppercase tracking-[.16em] text-rust">Writing…</span>}
      </div>
      {started ? children : <Pending className="mt-3 h-4 w-1/2 bg-bone-3" />}
      {active && <Pending className="mt-3 h-4 w-2/5 bg-bone-3" />}
    </div>
  );
}

function Items({ items }: { items: BeatdownExerciseItem[] }) {
  return (
    <div className="mt-2">
      {items.map((item, i) => (
        <div key={i} className="flex flex-wrap items-baseline gap-x-1 border-b border-line-soft py-1.5 last:border-b-0">
          <span className="font-medium">{item.exercise}</span>
          {item.reps && <span className="text-muted">{item.reps}</span>}
          <SourceTag source={item.source} />
        </div>
      ))}
    </div>
  );
}
