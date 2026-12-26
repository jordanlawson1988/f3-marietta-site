export interface FAQEntry {
  slug: string;
  question: string;
  answer: string;
  category: string;
}

export interface FaqGroup {
  category: string;
  entries: FAQEntry[];
}
