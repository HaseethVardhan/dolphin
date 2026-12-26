const PADDING = 24;
const NARROWEST = 56;
/** Longer text goes on in the next line. */
const WIDEST = 220;
/** The same when the table has to be scrolled, so that more of it is in sight. */
const WIDEST_SCROLLED = 160;

/** How wide a column wants to be, and how narrow it can be without breaking a word. */
interface ColumnNeed {
  wanted: number;
  least: number;
}

/** `cells` are the texts of one column. */
export function needOf(cells: string[]): ColumnNeed {
  return {
    wanted: columnWidth(cells.flatMap((cell) => cell.split('\n'))),
    least: columnWidth(cells.flatMap((cell) => cell.split(/\s+/))),
  };
}

function columnWidth(lines: string[]): number {
  const longest = Math.max(0, ...lines.map(textWidth));
  return Math.min(WIDEST, Math.max(NARROWEST, Math.ceil(longest) + PADDING));
}

/** About how wide bold text of 14 is, and never less. */
function textWidth(text: string): number {
  let width = 0;
  for (const character of text) {
    if (/[ijl.,:;'|!]/.test(character)) width += 4.8;
    else if (/[frt \-()[\]]/.test(character)) width += 6.2;
    else if (/[mwMW@%]/.test(character)) width += 13.2;
    // Chinese, Japanese and Korean, and emoji.
    else if (character >= '\u2e80') width += 15;
    else width += /\p{Lu}/u.test(character) ? 10.4 : 8.6;
  }
  return width;
}

/** Each column gives up a fair share of what it can spare, unless the table has to be scrolled anyway. */
export function fitColumns(needs: ColumnNeed[], room: number): number[] {
  const wanted = needs.reduce((sum, need) => sum + need.wanted, 0);
  const least = needs.reduce((sum, need) => sum + need.least, 0);
  if (wanted <= room) return needs.map((need) => need.wanted);
  if (least > room) {
    return needs.map((need) => Math.max(need.least, Math.min(need.wanted, WIDEST_SCROLLED)));
  }
  const share = (wanted - room) / (wanted - least);
  return needs.map((need) => Math.floor(need.wanted - (need.wanted - need.least) * share));
}
