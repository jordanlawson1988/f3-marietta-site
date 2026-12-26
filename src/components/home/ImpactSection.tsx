import { getImpactStats } from "@/lib/stats/getImpactStats";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";
import { formatHeroStamp } from "@/lib/backblast/rankHeroPhotos";
import { GENERIC_BACKBLAST_FALLBACK } from "@/lib/backblast/getBackblastImage";
import { ChamferButton } from "@/components/ui/brand/ChamferButton";
import { HeroPhotoBackdrop } from "@/components/ui/brand/HeroPhotoBackdrop";
import { MonoTag } from "@/components/ui/brand/MonoTag";
import { ScrollReveal } from "@/components/ui/brand/ScrollReveal";
import { TopoBackground } from "@/components/ui/brand/TopoBackground";

export async function ImpactSection() {
  const [stats, photo] = await Promise.all([
    getImpactStats(),
    getHeroPhotoForSlot("impact"),
  ]);
  const tiles = [
    { num: stats.uniqueHim, label: "Men have worked out with us" },
    { num: stats.workoutsLed, label: "Workouts held" },
    { num: stats.activeAOs, label: "Locations" },
    { num: stats.fngsThisYear, label: "First-timers this year" },
  ];

  return (
    <section id="new" className="relative bg-ink text-bone py-24 overflow-hidden">
      {/* Second-biggest PAX group of the quarter. The copy anchors left, so
          the gradient keeps the men visible on the right. */}
      <HeroPhotoBackdrop src={photo?.url ?? GENERIC_BACKBLAST_FALLBACK} />
      {!photo && <TopoBackground variant="dark" />}
      <div className="relative z-10 max-w-[1320px] mx-auto px-7 grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
        <ScrollReveal>
          <h2 className="font-display font-bold uppercase leading-[.86] text-[clamp(46px,7vw,96px)] tracking-[-.01em]">
            Just
            <br />
            <span className="font-serif italic text-steel normal-case tracking-normal">show up.</span>
          </h2>
          <p className="mt-8 max-w-md text-[16px] leading-[1.6] text-bone/85">
            No sign-up and no fee. Get there five minutes early and tell us your name.
          </p>
          <div className="mt-8">
            <ChamferButton href="/new-here" variant="steel" size="lg">Your First Workout</ChamferButton>
          </div>
          {photo && (
            <MonoTag variant="bone" className="block mt-8 text-[10px] tracking-[.2em]" data-testid="hero-stamp">
              {`// ${formatHeroStamp(photo)}`}
            </MonoTag>
          )}
        </ScrollReveal>

        <ScrollReveal delayMs={100}>
          <div className="grid grid-cols-2 border border-bone/20 bg-ink/55 backdrop-blur-[3px]">
            {tiles.map((t, i) => (
              <div
                key={t.label}
                className={`px-7 py-10 ${i % 2 === 0 ? "border-r border-bone/20" : ""} ${i < 2 ? "border-b border-bone/20" : ""}`}
              >
                <div className="font-display font-bold text-steel text-[clamp(48px,6vw,84px)] leading-none">
                  {t.num}
                </div>
                <div className="mt-3 font-mono text-[11px] tracking-[.15em] uppercase text-bone/75">{t.label}</div>
              </div>
            ))}
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
