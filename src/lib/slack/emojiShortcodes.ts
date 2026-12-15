/**
 * Slack emoji shortcode -> Unicode conversion (pure).
 *
 * The name map is generated from emoji-datasource (the iamcal data Slack's
 * short names come from); see scripts/generateEmojiMap.ts.
 */
import { EMOJI_SHORTCODE_MAP } from "./emojiShortcodeMap.generated";

/** Workspace custom emoji with no standard equivalent. */
const LOCAL_ALIASES: Readonly<Record<string, string>> = {
  flex: EMOJI_SHORTCODE_MAP["muscle"],
};

const SHORTCODE_RE = /:([a-z0-9_+-]+):/g;

let strippedIndex: Map<string, string> | null = null;

/** Known names with underscores removed, to repair `skull_and_crossbones` -> `skullandcrossbones`. */
function getStrippedIndex(): Map<string, string> {
  if (!strippedIndex) {
    strippedIndex = new Map();
    for (const [name, emoji] of Object.entries(EMOJI_SHORTCODE_MAP)) {
      if (!name.includes("_")) continue;
      const stripped = name.replace(/_/g, "");
      if (!strippedIndex.has(stripped)) strippedIndex.set(stripped, emoji);
    }
  }
  return strippedIndex;
}

/** Look up a single emoji name (no colons), including aliases and the mangled form. */
export function lookupEmojiShortcode(name: string): string | undefined {
  const key = name.toLowerCase();
  return (
    EMOJI_SHORTCODE_MAP[key] ??
    LOCAL_ALIASES[key] ??
    (key.includes("_") ? undefined : getStrippedIndex().get(key))
  );
}

/** Replace known `:name:` codes with Unicode; unknown names are left as-is. */
export function replaceEmojiShortcodes(text: string): string {
  if (!text || !text.includes(":")) return text ?? "";
  let out = "";
  let last = 0;
  const re = new RegExp(SHORTCODE_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const emoji = lookupEmojiShortcode(m[1]);
    if (emoji === undefined) {
      // Unknown: do not consume the closing colon, it may open the next code.
      re.lastIndex = m.index + 1;
      continue;
    }
    out += text.slice(last, m.index) + emoji;
    last = m.index + m[0].length;
  }
  return out + text.slice(last);
}

const MANGLED_EM_RE = /:[a-z0-9_+-]*(?:<em>[a-z0-9_+-]+<\/em>[a-z0-9_+-]*)+:/g;

/** Replace shortcodes in HTML text nodes only (never inside tags or attributes). */
export function replaceEmojiShortcodesInHtml(html: string): string {
  if (!html || !html.includes(":")) return html ?? "";
  // The ingest italic pass turned `:a_b_c:` into `:a<em>b</em>c:`; undo when the result is a known name.
  const repaired = html.replace(MANGLED_EM_RE, (match) => {
    const name = match.slice(1, -1).replace(/<\/?em>/g, "_");
    const emoji = EMOJI_SHORTCODE_MAP[name] ?? LOCAL_ALIASES[name];
    return emoji ?? match;
  });
  return repaired
    .split(/(<[^>]*>)/)
    .map((part) => (part.startsWith("<") ? part : replaceEmojiShortcodes(part)))
    .join("");
}
