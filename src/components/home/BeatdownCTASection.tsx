import { ChamferButton } from "@/components/ui/brand/ChamferButton";
import { ScrollReveal } from "@/components/ui/brand/ScrollReveal";

export function BeatdownCTASection() {
  return (
    <section className="bg-bone-2 py-20">
      <div className="max-w-[1320px] mx-auto px-7">
        <ScrollReveal>
          <div className="relative border-[1.5px] border-ink bg-bone p-10 md:p-14 clip-chamfer text-center">
            <h2 className="font-display font-bold uppercase leading-[.92] text-[clamp(36px,5vw,68px)] tracking-[-.01em]">
              Leading a workout?
              <br />
              <span className="font-serif italic text-steel normal-case tracking-normal">Build</span> a beatdown.
            </h2>
            <p className="mt-6 mx-auto max-w-2xl text-[16px] leading-[1.6] text-muted">
              The Beatdown Builder drafts a full workout plan from what this region has actually
              done. You can edit every line.
            </p>
            <div className="mt-8 flex justify-center">
              <ChamferButton href="/beatdown-builder" variant="ink" size="lg">
                Build a Beatdown
              </ChamferButton>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
