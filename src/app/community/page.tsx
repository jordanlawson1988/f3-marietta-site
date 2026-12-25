import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/brand/PageHeader";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";
import { formatHeroStamp } from "@/lib/backblast/rankHeroPhotos";
import { CTABand } from "@/components/ui/brand/CTABand";

export const metadata: Metadata = {
  title: "Community",
  description: "Fellowship is the 2nd F: coffee after the workout, lunches and time together that keep the men of F3 Marietta connected.",
};

// Hero photo comes from the shared daily data cache; the page itself only
// needs to regenerate once a day to pick up a new ranking.
export const revalidate = 86400;

export default async function CommunityPage() {
  const heroPhoto = await getHeroPhotoForSlot("community");
  return (
    <>
      <PageHeader
        eyebrow="§ The 2nd F"
        variant="ink"
        backgroundImage={heroPhoto?.url}
        backgroundStamp={heroPhoto ? formatHeroStamp(heroPhoto) : undefined}
        title={<>Fellowship.</>}
        kicker={<>The gloom builds the men. The community builds the region. Fellowship is the 2nd F: coffee after the workout, lunches and time together that turn a workout into friendships.</>}
      />

      {/* No event list: the three entries this page used to show were placeholder
          copy, not real events. Add a section here only from real, dated data. */}
      <CTABand
        variant="steel"
        title={<>Fall<br />in.</>}
        kicker={<>Want to know what is coming up? Ask us.</>}
        primary={{ label: "Contact Us", href: "/contact" }}
      />
    </>
  );
}
