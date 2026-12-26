import { CreedQuote } from "@/components/ui/brand/CreedQuote";
import { ScrollReveal } from "@/components/ui/brand/ScrollReveal";
import { TopoBackground } from "@/components/ui/brand/TopoBackground";

/** The F3 credo. */
export function CreedSection() {
  return (
    <section className="relative bg-ink text-bone py-20 overflow-hidden">
      <TopoBackground variant="dark" />
      <div className="relative z-10 max-w-[1320px] mx-auto px-7 text-center">
        <ScrollReveal>
          <CreedQuote variant="ink">
            Leave no man behind, but leave no man <span className="text-steel not-italic" style={{ fontStyle: "italic" }}>where you found him.</span>
          </CreedQuote>
        </ScrollReveal>
      </div>
    </section>
  );
}
