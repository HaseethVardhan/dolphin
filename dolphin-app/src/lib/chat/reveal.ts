/** Characters a second when little is waiting: quicker than people read, and still calm. */
const CALM_SPEED = 110;
/** Whatever is waiting is shown in about this long, so we never fall far behind the model. */
const CATCH_UP_MS = 600;
/** Quicker once the model is done, so that nobody waits for words we already have. */
const CATCH_UP_AT_END_MS = 300;
/** Beyond this we stop waiting for a word to end. Some languages write without spaces. */
const LONGEST_WORD = 24;
const IN_WORD = /[\p{L}\p{N}\p{M}]/u;

/**
 * How much of a reply to show after `elapsedMs` more. Text arrives in lumps, and this turns them into
 * a steady flow of whole words. `isWhole` when no more text will come, or none has for a while.
 */
export function nextShown(
  text: string,
  shown: number,
  elapsedMs: number,
  isWhole: boolean,
): number {
  const waiting = text.length - shown;
  if (waiting <= 0) return text.length;

  const speed = Math.max(CALM_SPEED / 1000, waiting / (isWhole ? CATCH_UP_AT_END_MS : CATCH_UP_MS));
  const wanted = Math.min(text.length, shown + Math.max(1, Math.round(speed * elapsedMs)));
  const end = wordEnd(text, wanted);
  if (end < text.length || isWhole || !IN_WORD.test(text[end - 1])) return end;
  // The last word may be only half there.
  return Math.max(shown, wordStart(text, end));
}

function wordEnd(text: string, from: number): number {
  const latest = Math.min(text.length, from + LONGEST_WORD);
  for (let at = from; at < latest; at += 1) {
    if (isSpace(text[at])) return at;
  }
  return wholeCharacter(text, latest);
}

function wordStart(text: string, end: number): number {
  const earliest = Math.max(0, end - LONGEST_WORD);
  for (let at = end; at > earliest; at -= 1) {
    if (isSpace(text[at - 1])) return at;
  }
  return earliest === 0 ? 0 : wholeCharacter(text, end);
}

function isSpace(character: string): boolean {
  return character === ' ' || character === '\n' || character === '\t';
}

/** An emoji takes two places, and half of one shows as a box. */
function wholeCharacter(text: string, at: number): number {
  const code = text.charCodeAt(at - 1);
  return code >= 0xd800 && code <= 0xdbff ? at - 1 : at;
}
