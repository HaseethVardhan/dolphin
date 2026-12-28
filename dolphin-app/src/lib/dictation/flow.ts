/** A word that is spoken, with the space before it. It keeps its key as long as it is the same word. */
export interface FlowWord {
  key: number;
  space: string;
  text: string;
  /** `flow`: it comes after everything else. `change`: it takes the place of others. */
  enters: 'flow' | 'change';
  /** How long after it came it begins to show, so that words follow each other. */
  waitMs: number;
  /** It no longer changes. */
  isFinished: boolean;
}

export interface Flow {
  /** All that is finished. */
  finished: string;
  pending: string;
  /** The part of it that no longer moves. */
  settled: string;
  /** The last sentence that was finished, and what may still change. */
  words: FlowWord[];
  nextKey: number;
}

/** Between two words that came together. */
const STEP_MS = 38;
/** However many come together, nobody waits for them. */
const LONGEST_WAIT_MS = 230;

export function startFlow(before: string): Flow {
  return { finished: before, pending: '', settled: before, words: [], nextKey: 0 };
}

/**
 * What is shown next, so that only what is new or has changed moves. Speech recognition says a sentence again and again while
 * it grows, and at its end the whole of it comes once more, put right. Whatever is the same word stays the same.
 */
export function flowOn(flow: Flow, finished: string, pending: string): Flow {
  if (finished === flow.finished && pending === flow.pending) return flow;
  const isLonger = finished !== flow.finished && finished.startsWith(flow.finished);
  // Somebody else has changed what was there before.
  const isOther = !finished.startsWith(flow.finished);
  const settled = isOther ? finished : isLonger ? flow.finished : flow.settled;
  const known = settled === flow.settled ? flow.words : flow.words.filter(({ isFinished }) => !isFinished);

  const inFinished = wordsOf(finished.slice(settled.length));
  const next = [...inFinished, ...wordsOf(pending)];
  const same = align(known, next);
  let { nextKey } = flow;
  let entering = 0;
  const words = next.map(({ space, text }, index): FlowWord => {
    const isFinished = index < inFinished.length;
    const word = same[index];
    if (word) return { ...word, space, text, isFinished };
    const enters = index < known.length ? 'change' : 'flow';
    // What only changes was there before, so all of it changes at once.
    const waitMs = enters === 'flow' ? Math.min(LONGEST_WAIT_MS, entering++ * STEP_MS) : 0;
    return { key: nextKey++, space, text, enters, waitMs, isFinished };
  });
  return { finished, pending, settled, words, nextKey };
}

function wordsOf(text: string): { space: string; text: string }[] {
  return [...text.matchAll(/(\s*)(\S+)/g)].map(([, space, word]) => ({ space, text: word }));
}

/** For each of the next words the one that it was before, in the longest order that both have in common. */
function align(known: FlowWord[], next: { text: string }[]): (FlowWord | null)[] {
  const before = known.map(({ text }) => bare(text));
  const after = next.map(({ text }) => bare(text));
  const common = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      common[i][j] = isSame(before[i], after[j])
        ? common[i + 1][j + 1] + 1
        : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  const same: (FlowWord | null)[] = after.map(() => null);
  for (let i = 0, j = 0; i < before.length && j < after.length; ) {
    if (isSame(before[i], after[j]) && common[i][j] === common[i + 1][j + 1] + 1) same[j++] = known[i++];
    else if (common[i + 1][j] >= common[i][j + 1]) i += 1;
    else j += 1;
  }
  return same;
}

/** "Meet," is the word "meet". */
function bare(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '') || text;
}

/** The last word is often there only by half, as "sha" of "shaam". */
function isSame(one: string, other: string): boolean {
  if (one === other) return true;
  const [short, long] = one.length < other.length ? [one, other] : [other, one];
  return short.length >= 2 && long.startsWith(short);
}
