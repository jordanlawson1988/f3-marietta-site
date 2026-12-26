import Link from "next/link";
import { getWorkoutSchedule } from "@/lib/workouts/getWorkoutSchedule";
import { SectionHead } from "@/components/ui/brand/SectionHead";
import { ScrollReveal } from "@/components/ui/brand/ScrollReveal";
import { AOCard } from "@/components/ui/AOCard";
import { groupWorkoutsByAo, scheduleKickerIntro } from "@/lib/workouts/scheduleDisplay";
import type { WorkoutWithRegion } from "@/types/workout";

/**
 * F3 Marietta's own workouts, one card each. The nearby regions and the day
 * filter live on /workouts, one link away.
 */
export async function WorkoutsPreviewSection() {
  const schedule = await getWorkoutSchedule();
  const mariettaOnly: WorkoutWithRegion[] = [];
  for (const day of Object.values(schedule)) {
    for (const region of day.regions) {
      if (region.region.slug !== "marietta") continue;
      for (const w of region.workouts) {
        mariettaOnly.push({
          ...w,
          region_name: region.region.name,
          region_slug: region.region.slug,
          region_is_primary: region.region.is_primary,
        });
      }
    }
  }
  const cards = groupWorkoutsByAo(mariettaOnly);

  return (
    <section id="workouts" className="bg-bone-2 py-20">
      <div className="max-w-[1320px] mx-auto px-5 sm:px-7">
        <ScrollReveal>
          <SectionHead
            h2={<>Find Your<br />Beatdown.</>}
            kicker={`${scheduleKickerIntro(mariettaOnly)}Pick one and show up. You do not need to sign up.`}
          />
        </ScrollReveal>

        <ScrollReveal>
          <div className="grid gap-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
            {cards.map((card) => (
              <AOCard key={card.id} ao={card} />
            ))}
          </div>
        </ScrollReveal>

        <div className="mt-10 flex justify-center">
          <Link
            href="/workouts"
            className="inline-flex items-center gap-2 font-display font-bold uppercase tracking-[.1em] text-[14px] text-steel-2 hover:gap-3 transition-all"
          >
            All workouts and nearby regions <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
