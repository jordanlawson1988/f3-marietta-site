import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/brand/PageHeader";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";
import { formatHeroStamp } from "@/lib/backblast/rankHeroPhotos";
import { CTABand } from "@/components/ui/brand/CTABand";
import { FAQList } from "@/components/ui/FAQList";
import { FEATURED_FAQ_SLUGS } from "@/lib/constants/faqFeatured";
import { groupFaqEntries } from "@/lib/faq/groupFaq";
import { loadFaqEntries } from "@/lib/faq/loadFaq";

export const metadata: Metadata = {
  title: "FAQ",
  description:
    "What men ask before a first F3 Marietta workout: cost, fitness level, what to bring and what happens.",
};

// Hero photo comes from the shared daily data cache; the page itself only
// needs to regenerate once a day to pick up a new ranking.
export const revalidate = 86400;

export default async function FAQPage() {
  const heroPhoto = await getHeroPhotoForSlot("faq");
  const entries = loadFaqEntries();
  const groups = groupFaqEntries(entries, FEATURED_FAQ_SLUGS);

  return (
    <>
      <PageHeader
        variant="ink"
        backgroundImage={heroPhoto?.url}
        backgroundStamp={heroPhoto ? formatHeroStamp(heroPhoto) : undefined}
        title={<>Common<br />Questions.</>}
        kicker={<>What men ask before a first workout. Search for anything else.</>}
      />

      <section className="bg-bone py-14">
        <div className="max-w-[1320px] mx-auto px-7">
          <FAQList entries={entries} groups={groups} featured={FEATURED_FAQ_SLUGS} />
        </div>
      </section>

      <CTABand
        variant="bone"
        title={<>Still have a question?</>}
        primary={{ label: "Contact Us", href: "/contact" }}
      />
    </>
  );
}
