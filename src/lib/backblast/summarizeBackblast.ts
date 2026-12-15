import { replaceEmojiShortcodes } from "@/lib/slack/emojiShortcodes";

export interface BackblastSummary {
  title: string | null;
  qName: string | null;
  paxCount: number | null;
}

type SummarizeInput = {
  title: string | null;
  q_name: string | null;
  pax_count: number | null;
  content_html: string | null;
  content_text: string | null;
};

const MENTION_OPEN = "\u0001";
const MENTION_CLOSE = "\u0002";
const SLACK_ID = /^[UW][A-Z0-9]{8,}$/;

function decode(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

/** Flatten stored html: mentions become \u0001name\u0002 markers, other tags become spaces. */
function flattenHtml(html: string): string {
  return decode(
    html
      .replace(/<span[^>]*class="mention"[^>]*>\s*@?([^<]*?)\s*<\/span>/g, `${MENTION_OPEN}$1${MENTION_CLOSE}`)
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function flattenText(text: string): string {
  // Unresolved ids (@U123...) are marked as mentions so they can be counted but never shown.
  return text
    .replace(/@([A-Za-z0-9_.'-]+)/g, `${MENTION_OPEN}$1${MENTION_CLOSE}`)
    .replace(/\s+/g, " ")
    .trim();
}

const MENTION_RE = new RegExp(`${MENTION_OPEN}([^${MENTION_CLOSE}]*)${MENTION_CLOSE}`, "g");

function parseTitle(flat: string): string | null {
  const m = flat.match(/^\s*Backblast!?\s*(.*?)\s*(?<![A-Za-z0-9])DATE\s*:/i);
  const raw = m?.[1]?.replace(new RegExp(`[${MENTION_OPEN}${MENTION_CLOSE}]`, "g"), "").trim();
  if (!raw) return null;
  return replaceEmojiShortcodes(raw);
}

function segmentAfter(flat: string, label: RegExp): string | null {
  const m = label.exec(flat);
  return m ? flat.slice(m.index + m[0].length) : null;
}

function parseQ(flat: string): string | null {
  const seg = segmentAfter(flat, /(?<![A-Za-z0-9])Q\s*:/);
  if (seg === null) return null;
  const end = seg.search(/(?<![A-Za-z0-9])PAX\s*:/i);
  const head = end >= 0 ? seg.slice(0, end) : seg;
  const mention = new RegExp(MENTION_RE.source).exec(head);
  if (!mention) return null;
  const name = mention[1].trim();
  return name && !SLACK_ID.test(name) ? name : null;
}

function parsePaxCount(flat: string): number | null {
  const count = flat.match(/(?<![A-Za-z0-9])COUNT\s*:\s*(\d{1,3})\b/i);
  if (count) return parseInt(count[1], 10);
  const seg = segmentAfter(flat, /(?<![A-Za-z0-9])PAX\s*:/i);
  if (seg === null) return null;
  const end = seg.search(/(?<![A-Za-z0-9])(FNGs?|COUNT|WARMUP|THE THANG|MOLESKIN\w*)\s*:/i);
  const head = end >= 0 ? seg.slice(0, end) : seg;
  const n = (head.match(MENTION_RE) ?? []).length;
  return n > 0 ? n : null;
}

/**
 * Title, Q and PAX count for a backblast. Structured columns win; otherwise
 * the stored Slackblast content is parsed. Never throws.
 */
export function summarizeBackblast(event: SummarizeInput): BackblastSummary {
  const out: BackblastSummary = {
    title: event.title?.trim() ? replaceEmojiShortcodes(event.title.trim()) : null,
    qName: event.q_name?.trim() || null,
    paxCount: event.pax_count ?? null,
  };
  if (out.title && out.qName && out.paxCount != null) return out;

  try {
    // Html has resolved handles (Q name); text has the cleaner header. Use each where it is stronger.
    const htmlFlat = event.content_html ? flattenHtml(event.content_html) : null;
    const textFlat = event.content_text ? flattenText(event.content_text) : null;
    const flats = [htmlFlat, textFlat].filter((f): f is string => !!f);

    if (!out.title) for (const f of [textFlat, htmlFlat]) if (f && !out.title) out.title = parseTitle(f);
    if (!out.qName) for (const f of flats) if (!out.qName) out.qName = parseQ(f);
    if (out.paxCount == null) for (const f of flats) if (out.paxCount == null) out.paxCount = parsePaxCount(f);
  } catch {
    // parsing is best effort
  }
  return out;
}
