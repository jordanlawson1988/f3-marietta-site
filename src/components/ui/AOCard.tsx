import Link from "next/link";
import { MonoTag } from "@/components/ui/brand/MonoTag";
import { StatusChip } from "@/components/ui/brand/StatusChip";
import { sessionLines, type AoGroup } from "@/lib/workouts/scheduleDisplay";
import type { WorkoutScheduleRow } from "@/types/workout";

type Props = {
  /** One AO and every day it meets. */
  ao: AoGroup<WorkoutScheduleRow>;
  /** Shown only where a list mixes regions; a card under its own region's heading does not repeat it. */
  regionLabel?: string;
  className?: string;
};

export function AOCard({ ao, regionLabel, className = "" }: Props) {
  const workout = ao.first;
  const launching = !workout.is_active;

  return (
    // The id is the landing spot for the TopBar's next-workout link and for
    // search results. scroll-margin clears the sticky navbar so the card
    // lands below it, not behind it.
    <article
      id={ao.id}
      style={{ scrollMarginTop: "120px" }}
      className={`group relative bg-bone border border-line-soft p-7 transition-all duration-300 hover:-translate-y-0.5 hover:border-ink hover:shadow-[0_10px_30px_rgba(12,12,12,.08)] target:ring-2 target:ring-steel ${className}`}
    >
      <span
        aria-hidden="true"
        className="absolute top-0 left-0 right-0 h-[3px] bg-steel origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
      />
      {/* Every listed workout is active, so only the exception is labeled. */}
      {(regionLabel || launching) && (
        <div className="flex items-center justify-between gap-3 mb-5">
          {regionLabel ? <MonoTag>{regionLabel}</MonoTag> : <span />}
          {launching && <StatusChip variant="launch">Launching</StatusChip>}
        </div>
      )}
      <h3 className="font-display font-bold uppercase text-[clamp(28px,3vw,34px)] leading-none tracking-[-.01em]">
        {workout.ao_name}
      </h3>
      {workout.location_name && (
        <div className="mt-3 flex items-center gap-1.5 text-muted font-mono text-[11px] tracking-[.1em] uppercase">
          <svg viewBox="0 0 16 16" className="w-3 h-3" fill="currentColor" aria-hidden="true">
            <path d="M8 1c-3 0-5.5 2.2-5.5 5 0 3.6 4.8 8.5 5 8.7.3.3.7.3 1 0 .2-.2 5-5.1 5-8.7 0-2.8-2.5-5-5.5-5zm0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4z" />
          </svg>
          <span>{workout.location_name}</span>
        </div>
      )}

      {/* When it meets: one line per start time and workout type. */}
      <ul className="mt-6 pt-5 border-t border-line-soft space-y-2.5">
        {sessionLines(ao.sessions).map((line) => (
          <li key={`${line.days}-${line.time}-${line.type}`} className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <MonoTag>{line.days}</MonoTag>
            <span className="font-display font-semibold text-[15px]">{line.time}</span>
            {line.type && (
              <span className="border-l-[3px] border-rust bg-rust/10 px-2.5 py-1 font-mono text-[11px] tracking-[.12em] uppercase text-rust">
                {line.type}
              </span>
            )}
          </li>
        ))}
      </ul>

      <Link
        href={workout.map_link ?? `https://www.google.com/maps?q=${encodeURIComponent(workout.address)}`}
        target="_blank"
        rel="noopener noreferrer"
        title="Open in maps"
        className="mt-5 inline-block font-mono text-[11px] leading-snug tracking-[.05em] text-steel hover:text-ink hover:underline underline-offset-4 transition-colors"
      >
        {workout.address}
      </Link>
    </article>
  );
}
