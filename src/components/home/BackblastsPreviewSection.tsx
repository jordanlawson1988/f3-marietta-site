import Link from "next/link";
import { getBackblastsPaginated } from "@/lib/backblast/getBackblastsPaginated";
import { SectionHead } from "@/components/ui/brand/SectionHead";
import { ScrollReveal } from "@/components/ui/brand/ScrollReveal";
import { BackblastFeatureCard } from "@/components/ui/BackblastFeatureCard";
import { BackblastListItem } from "@/components/ui/BackblastListItem";
import { getScheduleStartTimes } from "@/lib/workouts/getScheduleStartTimes";

export async function BackblastsPreviewSection() {
  const [{ rows }, schedule] = await Promise.all([
    getBackblastsPaginated({ page: 1, pageSize: 3 }),
    getScheduleStartTimes(),
  ]);
  const [feature, ...rest] = rows;

  return (
    <section id="reports" className="bg-bone py-20">
      <div className="max-w-[1320px] mx-auto px-7">
        <ScrollReveal>
          <SectionHead
            h2={<>Backblasts.</>}
            kicker={<>A backblast is the short report written after each workout: who led it (the Q) and who came (the PAX).</>}
          />
        </ScrollReveal>

        {feature ? (
          <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-8 items-stretch">
            <ScrollReveal><BackblastFeatureCard item={feature} schedule={schedule} /></ScrollReveal>
            <ScrollReveal delayMs={80}>
              <div className="border border-line-soft">
                {rest.map((item) => (
                  <BackblastListItem key={item.id} item={item} schedule={schedule} />
                ))}
              </div>
            </ScrollReveal>
          </div>
        ) : (
          <div className="py-16 text-center text-muted font-mono text-[12px] tracking-[.15em] uppercase">
            No backblasts yet. Check back soon.
          </div>
        )}

        <div className="mt-10 flex justify-center">
          <Link
            href="/backblasts"
            className="inline-flex items-center gap-2 font-display font-semibold uppercase tracking-[.1em] text-[14px] text-steel hover:gap-3 transition-all"
          >
            All backblasts <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
