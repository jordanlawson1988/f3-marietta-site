import Link from "next/link";
import Image from "next/image";
import { Facebook, Instagram } from "lucide-react";
import { SOCIAL_LINKS } from "@/lib/socialLinks";
import { FOOTER_LINKS } from "@/lib/constants/navigation";

// Lucide doesn't ship an X (Twitter rebrand) glyph — use a 24x24 inline mark.
function XMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

const SOCIALS = [
  { id: "facebook", label: "Facebook", href: SOCIAL_LINKS.facebook, Icon: Facebook },
  { id: "instagram", label: "Instagram", href: SOCIAL_LINKS.instagram, Icon: Instagram },
  { id: "x", label: "X", href: SOCIAL_LINKS.x, Icon: XMark },
] as const;

/** The same pages as the menu, the social links, and who we belong to. */
export function Footer() {
  return (
    <footer className="relative bg-ink text-bone">
      <div className="max-w-[1320px] mx-auto px-7 pt-14 pb-24 md:pb-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="flex items-center gap-3">
            <div className="rounded-full bg-bone p-1">
              <Image
                src="/images/new-f3-marietta-logo.png"
                alt=""
                width={72}
                height={72}
                className="h-14 w-14 rounded-full object-cover"
              />
            </div>
            <span className="font-display font-bold uppercase tracking-[.06em] text-[24px]">F3 Marietta</span>
          </div>
          <ul className="flex items-center gap-3">
            {SOCIALS.filter((s) => s.href).map(({ id, label, href, Icon }) => (
              <li key={id}>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`F3 Marietta on ${label}`}
                  className="inline-flex h-11 w-11 items-center justify-center border border-bone/25 text-bone hover:text-ink hover:bg-bone transition-colors"
                >
                  <Icon className="h-[18px] w-[18px]" />
                </a>
              </li>
            ))}
          </ul>
        </div>

        <nav aria-label="Footer" className="mt-8">
          <ul className="grid grid-cols-2 sm:flex sm:flex-wrap gap-x-8 gap-y-1">
            {FOOTER_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="inline-block py-2.5 font-display font-semibold uppercase tracking-[.05em] text-[16px] text-bone hover:text-steel transition-colors"
                >
                  {link.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <p className="mt-8 pt-6 border-t border-ink-3 font-mono text-[11px] tracking-[.1em] uppercase text-bone/70">
          F3 Marietta is a region of{" "}
          <a
            href="https://f3nation.com"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4 hover:text-bone"
          >
            F3 Nation
          </a>
          . Est. 2024.
        </p>
      </div>
    </footer>
  );
}
