import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/brand/PageHeader";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";
import { formatHeroStamp } from "@/lib/backblast/rankHeroPhotos";
import { GlossaryList } from "@/components/ui/GlossaryList";

export const metadata: Metadata = {
  title: "F3 Terms",
  description: "The words and exercise names used at F3 workouts: the F3 Lexicon and Exicon, plus a few of our own.",
};

// Hero photo comes from the shared daily data cache; the page itself only
// needs to regenerate once a day to pick up a new ranking.
export const revalidate = 86400;

export default async function GlossaryPage() {
  const heroPhoto = await getHeroPhotoForSlot("glossary");
  return (
    <>
      <PageHeader
        backgroundImage={heroPhoto?.url}
        backgroundStamp={heroPhoto ? formatHeroStamp(heroPhoto) : undefined}
        variant="ink"
        title={<>F3 Terms.</>}
        kicker={<>The words and exercise names you will hear at a workout. Search for one, or pick a letter.</>}
      />

      <section className="bg-bone py-14">
        <div className="max-w-[1320px] mx-auto px-7">
          <GlossaryList />
        </div>
      </section>
    </>
  );
}
