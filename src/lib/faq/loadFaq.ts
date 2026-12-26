import fs from "fs";
import path from "path";
import matter from "gray-matter";
import type { FAQEntry } from "@/lib/faq/types";

const FAQ_DIR = path.join(process.cwd(), "data", "content", "faq");

/** Every entry in data/content/faq, sorted by question. Read at build time. */
export function loadFaqEntries(): FAQEntry[] {
  const files = fs.readdirSync(FAQ_DIR).filter((f) => f.endsWith(".md") && f !== "README.md");
  const entries: FAQEntry[] = [];

  for (const file of files) {
    const raw = fs.readFileSync(path.join(FAQ_DIR, file), "utf-8");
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
