export const CONTINUE_INSTRUCTION =
  "[Your last message was cut off. Continue it from exactly the next character. Do not repeat anything, and do not mention this note.]";

const LONGEST_WORD = 40;
/** The mark of a list item, heading or quote with nothing after it. */
const LONE_MARK = /(^|\n)[ \t]*(?:[-*+•>]|#{1,6}|\d+[.)])[ \t]*$/;

/**
 * Drops the last word of a text that was cut off, and the list mark before it. Nobody can tell whether "As" was the whole word or
 * the start of "Asia", so the model writes it again, and what it writes always starts a new word.
 * Languages without spaces have no such word to drop, and need none.
 */
export function withoutLastWord(text: string): string {
  const word = /\S*$/.exec(text)?.[0] ?? "";
  if (word.length > LONGEST_WORD) return text;
  return text.slice(0, text.length - word.length).replace(LONE_MARK, "$1");
}
