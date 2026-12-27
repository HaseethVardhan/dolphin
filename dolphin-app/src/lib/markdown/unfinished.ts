/** A line that is only the start of a list, a box to tick, a heading, a quote or a rule. */
export const BARE_MARK = /^[ \t]*(?:[-*+_=#>|~`]+|\d+[.)]|[-*+][ \t]+\[[ xX]?\]?)[ \t]*$/;
const TABLE_ROW = /^[ \t]*\|/;
const DELIMITER_ROW = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** A link that has not come to its end: its words, and maybe part of its address. */
const OPEN_LINK = /^!?\[([^\]\n]*)(?:\](?:\([^)\n]*)?)?$/;
const WORD = /[\p{L}\p{N}]/u;
/** More marks that are open, or links in links, are no writing any more. Then they show as they are. */
const MOST_OPEN = 50;

/**
 * Markdown that stops halfway, made to look the way it will once the rest is there. Without this a
 * reply flashes stars, brackets and pipes while it is written.
 */
export function closeMarks(text: string): string {
  const lines = text.replace(/\n+$/, '').split('\n');
  const fence = openFence(lines);
  if (fence) {
    const last = lines.at(-1) ?? '';
    // The first ticks of the line that ends the code.
    return last && fence.startsWith(last.trim()) ? lines.slice(0, -1).join('\n') : text;
  }

  // The code has just ended, and nothing comes after it yet.
  if (FENCE.test(lines.at(-1) ?? '')) return text;

  if (BARE_MARK.test(lines.at(-1) ?? '')) lines.pop();
  dropTableHead(lines);

  // Marks never reach across an empty line, or from one item of a list to the next.
  let start = lines.length - 1;
  while (
    start > 0 &&
    lines[start - 1].trim() &&
    !/^[ \t]*(?:[-*+>#|]|\d+[.)])[ \t]/.test(lines[start])
  ) {
    start -= 1;
  }
  const before = lines.slice(0, Math.max(0, start));
  const open = lines.slice(Math.max(0, start)).join('\n');
  const closed = [...before, ...closeInline(open).split('\n')];
  // An item that was only the start of bold words or of a link has nothing to show yet.
  if (BARE_MARK.test(closed.at(-1) ?? '')) closed.pop();
  return closed.join('\n');
}

function openFence(lines: string[]): string | null {
  let fence: string | null = null;
  for (const line of lines) {
    const mark = FENCE.exec(line)?.[1];
    if (!mark) continue;
    if (fence === null) fence = mark;
    else if (mark.startsWith(fence) && line.trim() === mark) fence = null;
  }
  return fence;
}

/** The head of a table reads as a line of pipes until the row under it is there. */
function dropTableHead(lines: string[]): void {
  let start = lines.length;
  while (start > 0 && TABLE_ROW.test(lines[start - 1])) start -= 1;
  const rows = lines.length - start;
  const isWhole = rows >= 2 && DELIMITER_ROW.test(lines[start + 1]);
  const hasAllColumns = isWhole && columnsOf(lines[start + 1]) >= columnsOf(lines[start]);
  if (rows > 0 && !hasAllColumns) lines.length = start;
}

function columnsOf(row: string): number {
  return row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|').length;
}

function closeInline(text: string, depth = 0): string {
  const open: string[] = [];
  let at = 0;
  if (depth > MOST_OPEN) return text;

  while (at < text.length) {
    if (open.length > MOST_OPEN) return text;
    const character = text[at];

    if (character === '\\') {
      at += 2;
    } else if (character === '`') {
      const ticks = /^`+/.exec(text.slice(at))![0];
      const end = text.indexOf(ticks, at + ticks.length);
      if (end === -1) {
        const isEmpty = at + ticks.length === text.length;
        return close(isEmpty ? text.slice(0, at) : text + ticks, open);
      }
      at = end + ticks.length;
    } else if (character === '[' || (character === '!' && text[at + 1] === '[')) {
      const label = OPEN_LINK.exec(text.slice(at))?.[1];
      if (label !== undefined) return close(text.slice(0, at) + closeInline(label, depth + 1), open);
      at += 1;
    } else if (character === '*' || character === '_' || character === '~') {
      const run = new RegExp(`^\\${character}+`).exec(text.slice(at))![0];
      const before = text[at - 1] ?? ' ';
      const after = text[at + run.length];
      at += run.length;
      const isMark = character === '~' ? run.length === 2 : run.length <= 3;
      if (!isMark && after !== undefined) continue;

      const canClose = !/\s/.test(before);
      if (canClose && open.at(-1) === run) {
        open.pop();
      } else if (canClose && run.length === 3 && open.length > 1) {
        open.splice(-2);
      } else if (canClose && after === undefined && open.at(-1)?.startsWith(run)) {
        // The first star of two that end bold words.
        return close(text.slice(0, -run.length), open);
      } else if (after === undefined) {
        const isOpening = !WORD.test(before);
        return close(isOpening ? text.slice(0, -run.length) : text, open);
      } else if (
        !/\s/.test(after) &&
        !(WORD.test(before) && (character === '_' || run.length === 1))
      ) {
        open.push(run);
      }
    } else {
      at += 1;
    }
  }
  return close(text, open);
}

/** Puts the marks that are still open at the end, the last one first. */
function close(text: string, open: string[]): string {
  if (open.length === 0) return text;
  let end = text.trimEnd();
  const marks = [...open];
  // With nothing in it yet, a mark would show as it is.
  while (marks.length > 0 && end.endsWith(marks.at(-1)!) && isBareEnd(end, marks.at(-1)!)) {
    end = end.slice(0, -marks.pop()!.length).trimEnd();
  }
  return end + marks.reverse().join('');
}

function isBareEnd(text: string, mark: string): boolean {
  const before = text.at(-mark.length - 1);
  return before === undefined || /[\s([{"'*_~]/.test(before);
}
