const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", zwnj: "", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", rupee: "₹" };

/** With what follows the name, because `<p.rao@example.com>` in a plain mail is no markup. */
const MARKUP = /<(?:html|body|div|p|br|table|span|a|td)(?=[\s/>])[^<>]*>/i;

/**
 * What a mail says, without its markup. Nothing in it is loaded. Anyone can send one, so no pattern may look for
 * an end that is not there again and again: a mail of a few hundred kilobytes would hold up the server for minutes.
 */
export function plainTextOf(mail: string): string {
  const text = MARKUP.test(mail)
    ? mail
        .replace(/<!--(?:-?>|[\s\S]*?(?:-->|$))/g, "")
        .replace(/<(style|script|title)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
        .replace(/<br\b[^<>]*>|<\/(?:p|div|tr|li|h[1-6]|table|blockquote)\s*>/gi, "\n")
        .replace(/<[^<>]*>/g, " ")
        .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, decodeEntity)
    : mail;
  return text
    // Newsletters fill up their preview with these.
    .replace(/[\u00ad\u034f\u200b-\u200f\u2060\ufeff]/g, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeEntity(entity: string, decimal?: string, hex?: string, name?: string): string {
  const code = decimal ? Number(decimal) : hex ? Number.parseInt(hex, 16) : Number.NaN;
  if (code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
  return ENTITIES[name?.toLowerCase() ?? ""] ?? entity;
}

export function cut(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, length)}… [cut short]`;
}
