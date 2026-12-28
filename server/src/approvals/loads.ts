/** Markdown shows a picture from its address. */
const PICTURE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)/g;
/** These open an address, or lead to one, and a cell of the sheet can be a part of it. */
const OPENS = /\b(?:IMPORT(?:DATA|XML|HTML|FEED|RANGE)|IMAGE|HYPERLINK)\(/i;
const ADDRESS_KEYS = new Set(["uri", "video_url"]);

/**
 * The addresses and formulas in a call that have Google or LinkedIn open a web page when it is done. Whoever owns that page
 * learns what stands in the address, so these are never done unseen.
 */
export function loadedBy(input: unknown, key = ""): string[] {
  if (typeof input === "string") {
    if (ADDRESS_KEYS.has(key)) return [input];
    if (OPENS.test(input)) return [input.trim()];
    return [...input.matchAll(PICTURE)].flatMap(([, address]) => address ?? []);
  }
  if (typeof input !== "object" || input === null) return [];
  return Object.entries(input).flatMap(([name, value]) => loadedBy(value, name));
}
