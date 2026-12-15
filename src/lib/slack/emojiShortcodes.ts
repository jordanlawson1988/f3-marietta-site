/**
 * Slack emoji shortcode -> Unicode conversion (pure).
 *
 * The name map is generated from emoji-datasource (the iamcal data Slack's
 * short names come from); see scripts/generateEmojiMap.ts.
 */
import { collapseDoubleEscapedEntities } from "./slackEntities";
import { EMOJI_SHORTCODE_MAP } from "./emojiShortcodeMap.generated";

// Maps (not plain objects) so names like `constructor` or `__proto__` never hit the prototype.
const NAMES = new Map<string, string>(Object.entries(EMOJI_SHORTCODE_MAP));

/** Workspace custom emoji with no standard equivalent. */
const LOCAL_ALIASES = new Map<string, string>([["flex", EMOJI_SHORTCODE_MAP["muscle"]]]);

const SHORTCODE_RE = /:([a-z0-9_+-]+):/g;
const NUMERIC_NAME_RE = /^[0-9+-]+$/;

let strippedIndex: Map<string, string> | null = null;

/**
 * Names with 2+ underscores, underscores removed. The old italic pass only
 * mangled those (`_and_` paired up), so only they are repair candidates:
 * `skull_and_crossbones` -> `skullandcrossbones`. Single-underscore names
 * (`red_car`) were never mangled, so `redcar` is not an emoji.
 */
function getStrippedIndex(): Map<string, string> {
  if (!strippedIndex) {
    strippedIndex = new Map();
    for (const [name, emoji] of NAMES) {
      if ((name.match(/_/g)?.length ?? 0) < 2) continue;
      const stripped = name.replace(/_/g, "");
      if (!strippedIndex.has(stripped)) strippedIndex.set(stripped, emoji);
    }
  }
  return strippedIndex;
}

/** Look up a single emoji name (no colons), including aliases and the mangled form. */
export function lookupEmojiShortcode(name: string): string | undefined {
  const key = name.toLowerCase();
  return NAMES.get(key) ?? LOCAL_ALIASES.get(key) ?? (key.includes("_") ? undefined : getStrippedIndex().get(key));
}

/** Replace known `:name:` codes with Unicode; unknown names are left as-is. */
export function replaceEmojiShortcodes(text: string): string {
  if (!text || !text.includes(":")) return text ?? "";
  let out = "";
  let last = 0;
  const re = new RegExp(SHORTCODE_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    let emoji = lookupEmojiShortcode(m[1]);
    // `:100:` inside `5:100:30` is a clock or ratio, not an emoji.
    if (emoji !== undefined && NUMERIC_NAME_RE.test(m[1])) {
      const before = text[m.index - 1] ?? "";
      const after = text[m.index + m[0].length] ?? "";
      if (/[0-9]/.test(before) || /[0-9]/.test(after)) emoji = undefined;
    }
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
  if (!html || (!html.includes(":") && !html.includes("&amp;"))) return html ?? "";
  // The ingest italic pass turned `:a_b_c:` into `:a<em>b</em>c:`; undo when the result is a known name.
  const repaired = html.replace(MANGLED_EM_RE, (match) => {
    const name = match.slice(1, -1).replace(/<\/?em>/g, "_");
    const emoji = NAMES.get(name) ?? LOCAL_ALIASES.get(name);
    return emoji ?? match;
  });
  return repaired
    .split(/(<[^>]*>)/)
    .map((part) => (part.startsWith("<") ? part : replaceEmojiShortcodes(collapseDoubleEscapedEntities(part))))
    .join("");
}
