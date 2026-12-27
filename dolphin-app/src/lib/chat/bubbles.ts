import type { Token } from 'marked';

import { readMarkdown } from '@/lib/markdown/read-markdown';
import { BARE_MARK, closeMarks } from '@/lib/markdown/unfinished';

/** One message of a reply. People write several short ones rather than one long one. */
export interface Bubble {
  /** Where it starts in the text of the reply. */
  at: number;
  /** Tables and code stand on a card of their own. */
  kind: 'words' | 'table' | 'code';
  text: string;
  /** Nothing more will be added to it. */
  isWhole: boolean;
}

/** The end of the text that may still turn into a list, which belongs to the words before it. */
const MAYBE_LIST = /^[ \t]*\d{1,3}[.)]?[ \t]*$/;

/** `[1]: https://…`, on a line of its own. */
const ADDRESS = /^ {0,3}\[[^\]]+\]:[ \t]*\S/m;
/** `[words][1]`, `[words][]` or `[words]`, but no link that has its address with it. */
const REFERENCE = /(?<!!)\[([^\]\n]+)\](?:\[([^\]\n]*)\])?(?![([:])/g;

/**
 * Splits a reply into bubbles while it is written. Only the last one can still change, so only that one
 * is read again.
 */
export class BubbleReader {
  private done: Bubble[] = [];
  private source = '';
  private start = 0;

  /**
   * `cuts` are the places where Dolphin did something in between. Those always start a new bubble.
   * `status` is `cut-off` when no more will come, though the text may stop in the middle of anything.
   */
  read(text: string, cuts: number[], status: 'growing' | 'cut-off' | 'complete'): Bubble[] {
    if (!text.startsWith(this.source.slice(0, this.start))) {
      this.done = [];
      this.start = 0;
    }
    this.source = text;

    const found: Bubble[] = [];
    let from = this.start;
    for (const to of [...new Set(cuts), text.length]) {
      if (to <= from || to > text.length) continue;
      found.push(...split(text.slice(from, to), from));
      from = to;
    }

    const bubbles = [...this.done, ...found];
    const last = found.at(-1);
    // A line across or the address of a link is not a bubble, and may be all that was found.
    if (last) {
      last.isWhole = status !== 'growing' || cuts.includes(text.length);
      this.done = bubbles.slice(0, -1);
      this.start = last.at;
    }

    if (status === 'complete') return withLinks(bubbles, text);
    if (status === 'growing' || !last) return bubbles;
    const closed = closeMarks(last.text);
    return closed.trim() ? [...this.done, { ...last, text: closed }] : [...this.done];
  }
}

/** Links can keep their address at the end of the text, where the other bubbles do not see it. */
function withLinks(bubbles: Bubble[], text: string): Bubble[] {
  if (!ADDRESS.test(text)) return bubbles;
  const { links } = readMarkdown(text);
  return bubbles.map((bubble) => ({
    ...bubble,
    text: bubble.text.replace(REFERENCE, (all, words: string, name: string | undefined) => {
      const link = links[(name || words).toLowerCase().replace(/\s+/g, ' ')];
      return link && bubble.kind !== 'code' ? `[${words}](${link.href})` : all;
    }),
  }));
}

function split(text: string, offset: number): Bubble[] {
  const bubbles: Bubble[] = [];
  const tokens = readMarkdown(text);
  let current: Bubble | null = null;
  let previous: Token | null = null;
  let at = offset;

  for (const [index, token] of tokens.entries()) {
    const isLast = index === tokens.length - 1;
    if (token.type === 'hr') {
      current = null;
    } else if (token.type === 'space') {
      if (current) current.text += token.raw;
    } else if (token.type === 'def') {
      // Where a link goes. `withLinks` puts it in the link.
    } else if (current && belongsTo(token, previous, isLast)) {
      current.text += token.raw;
    } else {
      const kind = token.type === 'table' || token.type === 'code' ? token.type : 'words';
      const bubble: Bubble = { at, kind, text: token.raw, isWhole: true };
      bubbles.push(bubble);
      current = kind === 'words' ? bubble : null;
    }
    if (token.type !== 'space') previous = token;
    at += token.raw.length;
  }

  return bubbles.map((bubble) => ({ ...bubble, text: bubble.text.trimEnd() }));
}

/** A list or a quote goes with the words before it, and so does what stands under a heading. */
function belongsTo({ type, raw }: Token, previous: Token | null, isLast: boolean): boolean {
  if (type === 'list' || type === 'blockquote') return true;
  if (type === 'table' || type === 'code' || type === 'heading') return false;
  if (isLast && (BARE_MARK.test(raw) || MAYBE_LIST.test(raw))) return true;
  return previous?.type === 'heading';
}
