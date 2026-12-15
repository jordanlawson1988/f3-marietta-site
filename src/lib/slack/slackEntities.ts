/** Slack escapes only these three characters in message text. */
export function decodeSlackEntities(text: string): string {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/**
 * Collapse the double escape stored on older rows (`&amp;amp;` -> `&amp;`,
 * `&amp;lt;` -> `&lt;`, `&amp;gt;` -> `&gt;`). Never yields a raw `<`, so it
 * is safe on sanitized HTML text nodes.
 */
export function collapseDoubleEscapedEntities(text: string): string {
  return text.replace(/&amp;(amp|lt|gt);/g, "&$1;");
}
