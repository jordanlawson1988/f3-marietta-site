import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/brand/PageHeader";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";
import { formatHeroStamp } from "@/lib/backblast/rankHeroPhotos";
import { CTABand } from "@/components/ui/brand/CTABand";
import { WorkoutsFilter } from "@/components/home/WorkoutsFilter";
import { ScrollReveal } from "@/components/ui/brand/ScrollReveal";
import { getWorkoutSchedule } from "@/lib/workouts/getWorkoutSchedule";
import { scheduleKickerIntro } from "@/lib/workouts/scheduleDisplay";
import type { WorkoutWithRegion } from "@/types/workout";

export const metadata: Metadata = {
  title: "Workouts",
  description: "Where and when F3 Marietta works out. Free, outdoors, rain or shine.",
};

// ISR safety net. Primary refresh path is on-demand: admin workout/region
// mutations call revalidatePath('/workouts'). This hourly interval catches
// cases where the revalidation call didn't fire (cold start, deploy timing).
// Timed regenerations wake the Neon endpoint — keep this interval long.
export const revalidate = 3600;

export default async function WorkoutsPage() {
  const heroPhoto = await getHeroPhotoForSlot("workouts");
  const schedule = await getWorkoutSchedule();
  const flat: WorkoutWithRegion[] = [];
  for (const day of Object.values(schedule)) {
    for (const region of day.regions) {
      for (const w of region.workouts) {
        flat.push({
          ...w,
          region_name: region.region.name,
          region_slug: region.region.slug,
          region_is_primary: region.region.is_primary,
        });
      }
    }
  }

  return (
    <>
      <PageHeader
        variant="ink"
        backgroundImage={heroPhoto?.url}
        backgroundStamp={heroPhoto ? formatHeroStamp(heroPhoto) : undefined}
        title={<>Find Your<br />Beatdown.</>}
        kicker={`${scheduleKickerIntro(flat)}Pick one and show up. You do not need to sign up.`}
      />

      <section className="bg-bone py-16">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-7">
          <ScrollReveal>
            <WorkoutsFilter workouts={flat} />
          </ScrollReveal>
          <p className="mt-12 text-center text-[15px] text-muted">
            Nothing close to you?{" "}
            <Link href="/contact" className="text-steel underline underline-offset-4 hover:text-ink">Email us</Link>{" "}
            and we will help you start a workout.
          </p>
        </div>
      </section>

      <CTABand
        variant="ink"
        title={<>First time?</>}
        kicker={<>Here is how a first workout goes.</>}
        primary={{ label: "New Here", href: "/new-here" }}
      />
    </>
  );
}
