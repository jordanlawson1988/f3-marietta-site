import Link from "next/link";
import { MonoTag } from "@/components/ui/brand/MonoTag";
import { StatusChip } from "@/components/ui/brand/StatusChip";
import { aoAnchorId, dayCode, formatStartTime } from "@/lib/workouts/scheduleDisplay";
import type { WorkoutScheduleRow } from "@/types/workout";

type Props = {
  workout: WorkoutScheduleRow;
  /** Shown only where a list mixes regions; a card under its own region's heading does not repeat it. */
  regionLabel?: string;
  status?: "active" | "launch";
  qName?: string;
  className?: string;
};

export function AOCard({ workout, regionLabel, status = "active", qName, className = "" }: Props) {
  const dayLabel = dayCode(workout.day_of_week);
  const timeLabel = formatStartTime(workout.start_time);
  // Anchor for deep links from the TopBar "Next Muster" link. Per AO and
  // day, because there is a card per schedule row. scroll-margin clears the
  // sticky 56-72px navbar so the card lands below the chrome, not behind it.
  const anchorId = aoAnchorId(workout.ao_name, workout.day_of_week);

  return (
    <article
      id={anchorId}
      style={{ scrollMarginTop: "120px" }}
      className={`group relative bg-bone border border-line-soft p-7 transition-all duration-300 hover:-translate-y-0.5 hover:border-ink hover:shadow-[0_10px_30px_rgba(12,12,12,.08)] target:ring-2 target:ring-steel ${className}`}
    >
      <span
        aria-hidden="true"
        className="absolute top-0 left-0 right-0 h-[3px] bg-steel origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
      />
      {/* Every listed workout is active, so only the exception is labeled. */}
      {(regionLabel || status === "launch") && (
        <div className="flex items-center justify-between gap-3 mb-5">
          {regionLabel ? <MonoTag>{regionLabel}</MonoTag> : <span />}
          {status === "launch" && <StatusChip variant="launch">Launching</StatusChip>}
        </div>
      )}
      <h3 className="font-display font-bold uppercase text-[clamp(28px,3vw,34px)] leading-none tracking-[-.01em]">
        {workout.ao_name}
      </h3>
      <div className="mt-3 flex items-center gap-1.5 text-muted font-mono text-[11px] tracking-[.1em] uppercase">
        <svg viewBox="0 0 16 16" className="w-3 h-3" fill="currentColor" aria-hidden="true">
          <path d="M8 1c-3 0-5.5 2.2-5.5 5 0 3.6 4.8 8.5 5 8.7.3.3.7.3 1 0 .2-.2 5-5.1 5-8.7 0-2.8-2.5-5-5.5-5zm0 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4z" />
        </svg>
        <span>{workout.location_name ?? workout.address}</span>
      </div>

      <div className="mt-6 flex items-center justify-between pt-5 border-t border-line-soft">
        <div className="flex items-center gap-4">
          <MonoTag>{dayLabel}</MonoTag>
          <span className="font-display font-semibold text-[15px]">{timeLabel}</span>
        </div>
      </div>

      {workout.workout_type && (
        <div className="mt-3 border-l-[3px] border-rust bg-rust/10 px-3 py-2 font-mono text-[11px] tracking-[.12em] uppercase text-rust">
          // {workout.workout_type}
        </div>
      )}

      <div className="mt-5 flex items-start justify-between gap-4">
        {qName ? <MonoTag className="shrink-0 mt-0.5">{`Q · ${qName}`}</MonoTag> : <span />}
        <Link
          href={workout.map_link ?? `https://www.google.com/maps?q=${encodeURIComponent(workout.address)}`}
          target="_blank"
          rel="noopener noreferrer"
          title="Open in maps"
          className="font-mono text-[11px] leading-snug tracking-[.05em] text-steel text-right hover:text-ink hover:underline underline-offset-4 transition-colors"
        >
          {workout.address}
        </Link>
      </div>
    </article>
  );
}
