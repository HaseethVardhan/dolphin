const LONGEST_WORD = 40;
/** The words of a link whose address has not come to its end. */
const OPEN_LINK = /\[[^\]\n]*\]\([^)\s]*$/;
/** The mark of a list item, heading or quote with nothing after it. */
const LONE_MARK = /(^|\n)[ \t]*(?:[-*+•>]|#{1,6}|\d+[.)])[ \t]*$/;

/**
 * Drops the last word of a text that was cut off, and the list mark before it. Nobody can tell whether "As" was the whole word or
 * the start of "Asia", so the model writes it again, and what it writes always starts a new word. A link goes as a whole.
 * Languages without spaces have no such word to drop, and need none.
 */
export function withoutLastWord(text: string): string {
  const word = /\S*$/.exec(text)?.[0] ?? "";
  const link = OPEN_LINK.exec(text);
  // Half an address leads nowhere, however long it is.
  if (word.length > LONGEST_WORD && !link && !word.includes("://")) return text;
  return text.slice(0, link ? link.index : text.length - word.length).replace(LONE_MARK, "$1");
}
