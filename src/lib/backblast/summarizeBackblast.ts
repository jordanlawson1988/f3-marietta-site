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
  const cp = (n: number) => {
    try {
      return String.fromCodePoint(n);
    } catch {
      return "";
    }
  };
  return s
    .replace(/&#(\d+);/g, (_, d) => cp(parseInt(d, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => cp(parseInt(h, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function tidy(s: string): string {
  return s.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n+/g, "\n").trim();
}

/** Flatten stored html: mentions become \u0001name\u0002 markers, breaks become newlines. */
function flattenHtml(html: string): string {
  // Decode twice: older rows hold the double escape (&amp;amp;).
  return tidy(
    decode(
      decode(
        html
          .replace(/<span[^>]*class="mention"[^>]*>\s*@?([^<]*?)\s*<\/span>/g, `${MENTION_OPEN}$1${MENTION_CLOSE}`)
          .replace(/<br\s*\/?>|<\/p>|<\/h\d>|<\/li>/gi, "\n")
          .replace(/<[^>]*>/g, " "),
      ),
    ),
  );
}

function flattenText(text: string): string {
  // Unresolved ids (@U123...) are marked as mentions so they can be counted but never shown.
  return tidy(decode(text).replace(/@([A-Za-z0-9_.'-]+)/g, `${MENTION_OPEN}$1${MENTION_CLOSE}`));
}

const MENTION_RE = new RegExp(`${MENTION_OPEN}([^${MENTION_CLOSE}]*)${MENTION_CLOSE}`, "g");
const MARKERS_RE = new RegExp(`[${MENTION_OPEN}${MENTION_CLOSE}]`, "g");
const NOT_ALNUM_BEFORE = "(?<![A-Za-z0-9])";
const FIELD_LABEL = new RegExp(`${NOT_ALNUM_BEFORE}(?:DATE|AO|Q|PAX|FNGs?|COUNT)\\s*:`, "i");
const END_LABELS = new RegExp(
  `${NOT_ALNUM_BEFORE}(?:FNGs?|COUNT|COT|ANNOUNCEMENTS|NOTES|WARMUP|THE THANG|MARY|CONDITIONS|WEATHER|MOLESKIN\\w*)\\s*:`,
  "i",
);
const MAX_TITLE = 100;
const LEADING_PUNCT = /^[\s\-:/\u2013\u2014]+/;
const MAX_PLAIN_Q = 30;

function parseTitle(flat: string): string | null {
  const m = flat.match(/^\s*Backblast\s*(?:!|:|[-\u2013\u2014])\s*([^]*)$/i);
  if (!m) return null;
  // Emoji first: a leading `:santa:` must not lose its colon to the punctuation
  // strip. The strip also crosses the newline of `Backblast://` + title below.
  let rest = replaceEmojiShortcodes(m[1]).replace(LEADING_PUNCT, "");
  const nl = rest.indexOf("\n");
  if (nl >= 0) rest = rest.slice(0, nl);
  const label = rest.search(FIELD_LABEL);
  if (label >= 0) rest = rest.slice(0, label);
  const raw = rest.replace(MARKERS_RE, "").replace(LEADING_PUNCT, "").trim();
  if (!raw || raw.length > MAX_TITLE) return null;
  return raw;
}

function segmentAfter(flat: string, label: RegExp): string | null {
  const m = label.exec(flat);
  return m ? flat.slice(m.index + m[0].length) : null;
}

function parseQ(flat: string): string | null {
  const seg = segmentAfter(flat, new RegExp(`${NOT_ALNUM_BEFORE}Q\\s*:`));
  if (seg === null) return null;
  const ends = [seg.search(new RegExp(`${NOT_ALNUM_BEFORE}PAX\\s*:`, "i")), seg.search(END_LABELS)].filter((i) => i >= 0);
  const head = ends.length ? seg.slice(0, Math.min(...ends)) : seg;
  const mention = new RegExp(MENTION_RE.source).exec(head);
  if (mention) {
    const name = mention[1].trim();
    return name && !SLACK_ID.test(name) ? name : null;
  }
  // Hand-typed: a short plain name on the first line, up to a comma.
  const plain = head.split(/[\n,]/)[0].replace(/^[\s@]+/, "").replace(/[\s.,;:!]+$/, "");
  return plain && plain.length <= MAX_PLAIN_Q && !SLACK_ID.test(plain) ? plain : null;
}

function parsePaxCount(flat: string): number | null {
  const count = flat.match(/(?<![A-Za-z0-9])COUNT\s*:\s*(\d{1,3})\b/i);
  if (count) return parseInt(count[1], 10);
  const seg = segmentAfter(flat, /(?<![A-Za-z0-9])PAX\s*:/i);
  if (seg === null) return null;
  const end = seg.search(END_LABELS);
  if (end < 0) return null; // unbounded: cannot tell where the roster stops
  const head = seg.slice(0, end);
  const n = (head.match(MENTION_RE) ?? []).length;
  const leftover = head.replace(MENTION_RE, " ").replace(/\band\b/gi, " ").replace(/[\s,.;&+/-]+/g, "");
  return n > 0 && leftover === "" ? n : null;
}

/** True when the stored content opens with `Backblast <title>` and no separator: a sentence, not a title. */
function isSentenceFragment(title: string, flats: string[]): boolean {
  // Either side may hold `:code:` or the converted emoji, depending on when it was saved.
  const needle = replaceEmojiShortcodes(title.trim());
  return flats.some((f) => {
    const m = /^\s*Backblast\s+([^]*)$/i.exec(f);
    return !!m && replaceEmojiShortcodes(m[1]).startsWith(needle);
  });
}

function validColumnTitle(raw: string | null, flats: string[]): string | null {
  if (!raw) return null;
  const decoded = decode(decode(raw));
  const cleaned = replaceEmojiShortcodes(decoded).replace(LEADING_PUNCT, "").trim();
  if (!/[\p{L}\p{N}]/u.test(cleaned)) return null;
  if (isSentenceFragment(decoded, flats)) return null;
  return cleaned;
}

/**
 * Title, Q and PAX count for a backblast. Structured columns win (a column
 * title must first pass a validity check); otherwise the stored Slackblast
 * content is parsed. Never throws. Returns plain text (React escapes).
 */
export function summarizeBackblast(event: SummarizeInput): BackblastSummary {
  let flats: string[] = [];
  let htmlFlat: string | null = null;
  let textFlat: string | null = null;
  try {
    htmlFlat = event.content_html ? flattenHtml(event.content_html) : null;
    textFlat = event.content_text ? flattenText(event.content_text) : null;
    flats = [htmlFlat, textFlat].filter((f): f is string => !!f);
  } catch {
    // parsing is best effort
  }

  let colTitle: string | null = null;
  try {
    colTitle = validColumnTitle(event.title, flats);
  } catch {
    colTitle = null;
  }
  const out: BackblastSummary = {
    title: colTitle,
    qName: event.q_name?.trim() ? decode(decode(event.q_name.trim())) : null,
    paxCount: event.pax_count ?? null,
  };
  if (out.title && out.qName && out.paxCount != null) return out;

  try {
    if (!out.title) for (const f of [textFlat, htmlFlat]) if (f && !out.title) out.title = parseTitle(f);
    if (!out.qName) for (const f of flats) if (!out.qName) out.qName = parseQ(f);
    if (out.paxCount == null) for (const f of flats) if (out.paxCount == null) out.paxCount = parsePaxCount(f);
  } catch {
    // parsing is best effort
  }
  return out;
}
