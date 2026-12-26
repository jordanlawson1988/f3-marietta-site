import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/brand/PageHeader";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";
import { formatHeroStamp } from "@/lib/backblast/rankHeroPhotos";
import { SectionHead } from "@/components/ui/brand/SectionHead";
import { CTABand } from "@/components/ui/brand/CTABand";
import { MonoTag } from "@/components/ui/brand/MonoTag";
import { ScrollReveal } from "@/components/ui/brand/ScrollReveal";
import { PaxMosaic } from "@/components/about/PaxMosaic";
import { BrotherhoodGallery } from "@/components/about/BrotherhoodGallery";

export const metadata: Metadata = {
  title: "About",
  description: "What F3 is, what it stands for, and how F3 Marietta started.",
};

// Both photo galleries pull recent backblasts from the DB. Fresh photos
// arrive on-demand: /api/slack/events revalidates /about on every upsert.
// The hourly interval is only a safety net — timed regenerations wake the
// Neon endpoint, so short intervals burn compute without adding freshness.
export const revalidate = 3600;

const TIMELINE = [
  { date: "JUN 2024", title: "The Battlefield opens", body: "Our first workout, at Marietta High School. Six men show up." },
  { date: "SEP 2024", title: "A second location", body: "The Last Stand opens." },
  { date: "DEC 2025", title: "An official region", body: "F3 Nation recognizes F3 Marietta as a region." },
];

export default async function AboutPage() {
  const heroPhoto = await getHeroPhotoForSlot("about");
  return (
    <>
      <PageHeader
        backgroundImage={heroPhoto?.url}
        backgroundStamp={heroPhoto ? formatHeroStamp(heroPhoto) : undefined}
        variant="ink"
        title={<>About<br />F3 Marietta.</>}
        kicker={
          <>
            F3 is a national network of free workouts for men, led by the men themselves. Its mission is to build
            small workout groups that make men better leaders at home, at work and in their community.
          </>
        }
      />

      {/* Real PAX photos pulled from the most-recent backblasts. Hidden if
          the database doesn't have enough real photos to render honestly. */}
      <PaxMosaic />

      {/* Editorial 3-photo gallery, between the mission and the timeline. */}
      <BrotherhoodGallery />

      <section className="bg-bone py-20">
        <div className="max-w-[1320px] mx-auto px-7">
          <ScrollReveal>
            <SectionHead h2={<>A short history.</>} align="left" />
          </ScrollReveal>
          <ol className="relative border-l border-line-soft ml-2">
            {TIMELINE.map((t, i) => (
              <ScrollReveal
                key={t.date}
                delayMs={i * 80}
                as="li"
                className="relative pl-8 pb-10 last:pb-0"
              >
                <span className="absolute left-[-7px] top-2 w-3 h-3 rounded-full bg-steel" aria-hidden="true" />
                <MonoTag variant="steel">{t.date}</MonoTag>
                <h3 className="mt-2 font-display font-bold uppercase text-[28px] tracking-[-.01em] leading-tight">{t.title}</h3>
                <p className="mt-2 text-[15px] leading-[1.6] text-muted max-w-xl">{t.body}</p>
              </ScrollReveal>
            ))}
          </ol>
        </div>
      </section>

      <CTABand
        variant="steel"
        title={<>Work out<br />with us.</>}
        primary={{ label: "Find a Workout", href: "/workouts" }}
      />
    </>
  );
}
