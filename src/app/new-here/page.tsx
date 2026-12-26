import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/brand/PageHeader";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";
import { formatHeroStamp } from "@/lib/backblast/rankHeroPhotos";
import { ScrollReveal } from "@/components/ui/brand/ScrollReveal";
import { CTABand } from "@/components/ui/brand/CTABand";
import { ClipFrame } from "@/components/ui/brand/ClipFrame";

export const metadata: Metadata = {
  title: "New Here",
  description: "Your first F3 Marietta workout, step by step: when to arrive, what to bring and what happens.",
};

// The one page for a first-timer. It holds what the old FNGs and What to
// Expect pages said as well. No clock times here: the start time is on the
// Workouts page, which reads it from the schedule.
const STEPS: Array<{ name: string; body: ReactNode }> = [
  {
    name: "Show up",
    body: (
      <>
        Get there five minutes before the start time on the{" "}
        <Link href="/workouts" className="text-steel underline underline-offset-4 hover:text-ink">Workouts page</Link>.
        You do not need to sign up or tell anyone you are coming.
      </>
    ),
  },
  {
    name: "Say hello",
    body: "Tell the group your first name and that it is your first time. A first-timer is called an FNG, short for Friendly New Guy. Every man there was one once.",
  },
  {
    name: "Warm up",
    body: "The man leading that day is called the Q. He starts with a short disclaimer: you take part at your own risk, so go at your own pace. Then he leads a warm-up.",
  },
  {
    name: "Work out",
    body: "The workout runs 45 to 60 minutes, outdoors, mostly bodyweight exercises. Some days are a run or a ruck, which is a walk with a weighted pack. You can modify any exercise.",
  },
  {
    name: "Close out",
    body: "Everyone circles up and says their name, and someone shares a short reflection or prayer. Then the group gives you your F3 name, a nickname that sticks.",
  },
];

const BRING = [
  "Clothes and shoes that can get wet and muddy",
  "Water",
  "Work gloves if you want them, for the pavement",
];

// Hero photo comes from the shared daily data cache; the page itself only
// needs to regenerate once a day to pick up a new ranking.
export const revalidate = 86400;

export default async function NewHerePage() {
  const heroPhoto = await getHeroPhotoForSlot("newHere");
  return (
    <>
      <PageHeader
        variant="ink"
        backgroundImage={heroPhoto?.url}
        backgroundStamp={heroPhoto ? formatHeroStamp(heroPhoto) : undefined}
        title={<>Your First<br />Workout.</>}
        kicker={<>It costs nothing and you do not need to be in shape. Here is how a first workout goes.</>}
      />

      <section className="bg-bone py-16">
        <div className="max-w-[1320px] mx-auto px-7 grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-14">
          <ol className="border-y border-line-soft">
            {STEPS.map((s, i) => (
              <ScrollReveal
                key={s.name}
                as="li"
                delayMs={i * 60}
                className={`flex items-start gap-5 sm:gap-8 py-8 ${i < STEPS.length - 1 ? "border-b border-line-soft" : ""}`}
              >
                <div aria-hidden="true" className="shrink-0 min-w-[1.15em] font-display font-bold uppercase text-steel leading-none text-[clamp(54px,7vw,88px)]">
                  {String(i + 1).padStart(2, "0")}
                </div>
                <div className="flex-1 pt-2">
                  <h2 className="font-display font-bold uppercase text-[24px] tracking-[-.01em]">{s.name}</h2>
                  <p className="mt-2 text-[16px] leading-[1.6] text-muted max-w-xl">{s.body}</p>
                </div>
              </ScrollReveal>
            ))}
          </ol>

          <div>
            <ScrollReveal>
              <ClipFrame padding="p-8">
                <h2 className="font-display font-bold uppercase text-[20px] tracking-[-.01em]">What to bring</h2>
                <ul className="mt-5 space-y-3">
                  {BRING.map((b) => (
                    <li key={b} className="flex items-start gap-3 text-[15px] text-ink">
                      <span className="mt-2 inline-block w-1.5 h-1.5 bg-steel" aria-hidden="true" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-5 text-[15px] text-muted">No money and no equipment.</p>
              </ClipFrame>
            </ScrollReveal>
          </div>
        </div>
      </section>

      <CTABand
        variant="gradient"
        title={<>Pick a<br />workout.</>}
        primary={{ label: "Find a Workout", href: "/workouts" }}
      />
    </>
  );
}
