import { HomeHero } from "@/components/home/HomeHero";
import { AskSection } from "@/components/home/AskSection";
import { ThreeFsSection } from "@/components/home/ThreeFsSection";
import { CreedPrinciplesSection } from "@/components/home/CreedPrinciplesSection";
import { WorkoutsPreviewSection } from "@/components/home/WorkoutsPreviewSection";
import { BackblastsPreviewSection } from "@/components/home/BackblastsPreviewSection";
import { BeatdownCTASection } from "@/components/home/BeatdownCTASection";
import { ImpactSection } from "@/components/home/ImpactSection";
import { JoinCTASection } from "@/components/home/JoinCTASection";
import { MarqueeRibbon } from "@/components/layout/MarqueeRibbon";
import { getWeeklyPaxCount } from "@/lib/stats/getWeeklyPaxCount";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";

/**
 * ISR safety net. Primary refresh path is on-demand:
 * /api/slack/events calls revalidatePath('/') on every upsert/delete.
 * This interval only catches cases where the webhook didn't fire or the
 * revalidation call failed (e.g., function cold-start timeout). Kept at
 * one hour: every timed regeneration is a Neon wake (~5 min of compute
 * on the free-tier autosuspend), so shorter intervals mostly burn CU-hrs.
 */
export const revalidate = 3600;

export default async function Home() {
  const [weeklyPax, heroPhoto] = await Promise.all([
    getWeeklyPaxCount(),
    getHeroPhotoForSlot("home"),
  ]);

  return (
    <>
      <HomeHero weeklyPax={weeklyPax} photo={heroPhoto} />
      <AskSection />
      <MarqueeRibbon />
      <ThreeFsSection />
      <CreedPrinciplesSection />
      <MarqueeRibbon />
      <WorkoutsPreviewSection />
      <BackblastsPreviewSection />
      <BeatdownCTASection />
      <ImpactSection />
      <JoinCTASection />
    </>
  );
}
