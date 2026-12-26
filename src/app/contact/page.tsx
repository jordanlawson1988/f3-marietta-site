import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/brand/PageHeader";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";
import { formatHeroStamp } from "@/lib/backblast/rankHeroPhotos";
import { ChamferButton } from "@/components/ui/brand/ChamferButton";
import { MonoTag } from "@/components/ui/brand/MonoTag";
import { ClipFrame } from "@/components/ui/brand/ClipFrame";
import { CONTACT_EMAIL } from "@/lib/constants/contact";

export const metadata: Metadata = {
  title: "Contact",
  description: "Email F3 Marietta with a question about a first workout, a media request, or to start a workout near you.",
};

// Hero photo comes from the shared daily data cache; the page itself only
// needs to regenerate once a day to pick up a new ranking.
export const revalidate = 86400;

export default async function ContactPage() {
  const heroPhoto = await getHeroPhotoForSlot("contact");
  return (
    <>
      <PageHeader
        variant="ink"
        backgroundImage={heroPhoto?.url}
        backgroundStamp={heroPhoto ? formatHeroStamp(heroPhoto) : undefined}
        title={<>Contact Us.</>}
        kicker={<>Have a question about a first workout, or want to start a workout near you? Email us.</>}
      />

      <section className="bg-bone py-20">
        <div className="max-w-[1320px] mx-auto px-7 grid grid-cols-1 lg:grid-cols-2 gap-12">
          <div>
            <div>
              <ClipFrame padding="p-7" className="flex items-center justify-between flex-wrap gap-3">
                <div className="min-w-0">
                  <MonoTag>Email</MonoTag>
                  <div
                    data-testid="contact-email"
                    className="mt-1 font-display font-bold uppercase tracking-[.02em] text-[22px] break-all"
                  >
                    {CONTACT_EMAIL}
                  </div>
                </div>
                <ChamferButton href={`mailto:${CONTACT_EMAIL}`} variant="ink" size="sm">Email</ChamferButton>
              </ClipFrame>
            </div>
          </div>

          <form
            action={`mailto:${CONTACT_EMAIL}`}
            method="POST"
            encType="text/plain"
            className="bg-bone-2 border border-line-soft p-8"
          >
            <MonoTag variant="ink">Send a Message</MonoTag>
            <div className="mt-6 grid gap-5">
              <label className="block">
                <span className="block font-mono text-[11px] tracking-[.15em] uppercase text-ink-2 mb-2">Topic</span>
                <select name="topic" className="w-full border border-line-soft bg-transparent px-3 py-2 font-mono text-[13px] tracking-[.05em] uppercase focus:outline-none focus:border-ink">
                  <option>General</option>
                  <option>First workout</option>
                  <option>Media</option>
                  <option>Start a workout near me</option>
                </select>
              </label>
              <label className="block">
                <span className="block font-mono text-[11px] tracking-[.15em] uppercase text-ink-2 mb-2">Name</span>
                <input required name="name" className="w-full border border-line-soft bg-transparent px-3 py-2 focus:outline-none focus:border-ink" />
              </label>
              <label className="block">
                <span className="block font-mono text-[11px] tracking-[.15em] uppercase text-ink-2 mb-2">Email</span>
                <input required type="email" name="email" className="w-full border border-line-soft bg-transparent px-3 py-2 focus:outline-none focus:border-ink" />
              </label>
              <label className="block">
                <span className="block font-mono text-[11px] tracking-[.15em] uppercase text-ink-2 mb-2">Message</span>
                <textarea required name="message" rows={5} className="w-full border border-line-soft bg-transparent px-3 py-2 focus:outline-none focus:border-ink" />
              </label>
              <div className="pt-1">
                <ChamferButton type="submit" variant="ink" size="md">Send Message</ChamferButton>
              </div>
            </div>
          </form>
        </div>
      </section>
    </>
  );
}
