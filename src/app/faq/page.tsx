import type { Metadata } from "next";
import fs from "fs";
import path from "path";
import matter from "gray-matter";
import { PageHeader } from "@/components/ui/brand/PageHeader";
import { getHeroPhotoForSlot } from "@/lib/backblast/getHeroPhotos";
import { formatHeroStamp } from "@/lib/backblast/rankHeroPhotos";
import { CTABand } from "@/components/ui/brand/CTABand";
import { FAQList, type FAQEntry } from "@/components/ui/FAQList";
import { FEATURED_FAQ_SLUGS } from "@/lib/constants/faqFeatured";

function loadFAQEntries(): FAQEntry[] {
  const faqDir = path.join(process.cwd(), "data", "content", "faq");
  const files = fs.readdirSync(faqDir).filter((f) => f.endsWith(".md") && f !== "README.md");

  const entries: FAQEntry[] = [];

  for (const file of files) {
    const raw = fs.readFileSync(path.join(faqDir, file), "utf-8");
    const { data, content } = matter(raw);

    const questionMatch = content.match(/### Question\s+([\s\S]*?)(?=###|$)/);
    const answerMatch = content.match(/### Answer\s+([\s\S]*?)(?=###|$)/);

    if (questionMatch && answerMatch) {
      entries.push({
        slug: file.replace(/\.md$/, ""),
        question: questionMatch[1].trim(),
        answer: answerMatch[1].trim(),
        category: typeof data.category === "string" ? data.category : "General",
      });
    }
  }

  entries.sort((a, b) => a.question.localeCompare(b.question));
  return entries;
}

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
  const entries = loadFAQEntries();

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
          <FAQList entries={entries} featured={FEATURED_FAQ_SLUGS} />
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
