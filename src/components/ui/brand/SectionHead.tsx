import type { ReactNode } from "react";
import { EyebrowLabel } from "./EyebrowLabel";

type Props = {
  /** Small label above the heading. Leave it out when the heading says it. */
  eyebrow?: ReactNode;
  h2: ReactNode;
  kicker?: ReactNode;
  align?: "left" | "center" | "split";
  id?: string;
  variant?: "bone" | "ink";
  className?: string;
  /** Pass "h1" when this heads the page itself. */
  as?: "h1" | "h2";
};

export function SectionHead({ eyebrow, h2, kicker, align = "split", id, variant = "bone", className = "", as: Heading = "h2" }: Props) {
  const eyebrowVariant = variant === "ink" ? "bone" : "muted";
  const kickerColor = variant === "ink" ? "text-bone/70" : "text-muted";

  if (align === "split") {
    return (
      <div id={id} className={`grid grid-cols-1 md:grid-cols-[1fr_2fr] gap-8 md:gap-16 mb-14 ${className}`}>
        <div>
          {eyebrow && <EyebrowLabel variant={eyebrowVariant} withRule>{eyebrow}</EyebrowLabel>}
          <Heading className={`${eyebrow ? "mt-5 " : ""}font-display font-bold uppercase leading-[.9] text-[clamp(42px,6vw,88px)] tracking-[-.01em]`}>
            {h2}
          </Heading>
        </div>
        {kicker && (
          <div className={`max-w-xl text-[17px] leading-[1.6] ${kickerColor} self-end pb-2`}>
            {kicker}
          </div>
        )}
      </div>
    );
  }

  const alignClass = align === "center" ? "text-center items-center" : "items-start";
  return (
    <div id={id} className={`flex flex-col gap-5 mb-14 ${alignClass} ${className}`}>
      {eyebrow && <EyebrowLabel variant={eyebrowVariant} withRule>{eyebrow}</EyebrowLabel>}
      <Heading className="font-display font-bold uppercase leading-[.9] text-[clamp(42px,6vw,88px)] tracking-[-.01em]">
        {h2}
      </Heading>
      {kicker && <div className={`max-w-xl text-[17px] leading-[1.6] ${kickerColor}`}>{kicker}</div>}
    </div>
  );
}
