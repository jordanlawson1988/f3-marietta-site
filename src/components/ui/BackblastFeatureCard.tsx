import Link from "next/link";
import { PhotoWithFallback } from "@/components/ui/PhotoWithFallback";
import { MonoTag } from "@/components/ui/brand/MonoTag";
import { BackblastSummaryLine } from "@/components/ui/BackblastSummaryLine";
import { getBackblastCardSummary } from "@/lib/backblast/backblastCardSummary";
import type { ScheduleStartTimes } from "@/lib/backblast/backblastSummaryLine";
import { getBackblastImage } from "@/lib/backblast/getBackblastImage";
import type { F3EventRow } from "@/lib/backblast/getBackblastsPaginated";

type Props = { item: F3EventRow; className?: string; schedule?: ScheduleStartTimes | null };

export function BackblastFeatureCard({ item, className = "", schedule }: Props) {
  const { title, parts } = getBackblastCardSummary(item, schedule);
  const photo = getBackblastImage(item.id, item.image_url);

  return (
    <Link
      href={`/backblasts/${item.id}`}
      className={`relative block bg-ink text-bone overflow-hidden border border-ink-3 p-11 min-h-[520px] group ${className}`}
    >
      {/* Hero photo */}
      <PhotoWithFallback
        src={photo}
        alt=""
        aria-hidden="true"
        fill
        className="object-cover opacity-[.32] group-hover:opacity-[.42] transition-opacity duration-500"
        sizes="(min-width: 1024px) 60vw, 100vw"
        priority={false}
      />
      {/* Legibility gradient — dark at top-left where text sits */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(115deg, rgba(10,13,18,.92) 0%, rgba(10,13,18,.78) 45%, rgba(10,13,18,.45) 100%)",
        }}
      />
      <div className="relative z-10 flex flex-col min-h-[432px]">
        <MonoTag variant="steel">{item.ao_display_name ?? "F3 Marietta"}</MonoTag>
        <h3 className="mt-5 font-display font-bold uppercase text-[clamp(36px,4vw,56px)] leading-[.92] tracking-[-.01em] max-w-[580px] mb-8">
          {title}
        </h3>
        {parts.length > 0 && (
          <div className="mt-auto pt-6 border-t border-bone/20 font-mono text-[11px] tracking-[.15em] uppercase text-bone/80">
            <BackblastSummaryLine parts={parts} />
          </div>
        )}
      </div>
    </Link>
  );
}
