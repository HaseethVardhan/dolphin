import { lexer, type TokensList } from 'marked';

/** Quotes and points in each other. Nobody writes more of them, and each level takes from the stack of the reader. */
const MOST_MARKS = 60;
const MARK = String.raw`[ \t]*(?:>|[-*+][ \t]|\d{1,9}[.)][ \t])`;
/** Not a line across, which is made of the same signs. */
const TOO_DEEP = new RegExp(`^(?!(?:[ \\t]*[-*_])+[ \\t]*$)((?:${MARK}){${MOST_MARKS}})((?:${MARK})+)`, 'gm');
/** Takes a place in the text, and none on the screen. */
const NOTHING = '\u200b';

/**
 * Reads Markdown, whatever a model has written. A reply stays in the chat for good, so one that could not be read would
 * stop the app at every start. Everything keeps its place, because others count on where a block begins.
 */
export function readMarkdown(text: string): TokensList {
  try {
    return lexer(text.replace(TOO_DEEP, (_, kept: string, more: string) => kept + NOTHING.repeat(more.length)));
  } catch {
    // Too much of something else for the stack of this device. The words are still there to be read.
    const words = { type: 'text', raw: text, text };
    return Object.assign([{ type: 'paragraph', raw: text, text, tokens: [words] }], { links: {} });
  }
}
