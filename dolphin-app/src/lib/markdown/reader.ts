import type { MarkedToken } from 'marked';

import { readMarkdown } from '@/lib/markdown/read-markdown';
import { closeMarks } from '@/lib/markdown/unfinished';

/**
 * Reads text that grows. A block that has another after it cannot change any more, so only the end is
 * read again, and a long reply costs no more to show than a short one.
 */
export class MarkdownReader {
  private done = '';
  private doneBlocks: MarkedToken[] = [];

  /** The blocks of `text`. `isWhole` when no more will come. */
  read(text: string, isWhole: boolean): MarkedToken[] {
    if (isWhole) return blocksOf(text);
    if (!text.startsWith(this.done)) {
      this.done = '';
      this.doneBlocks = [];
    }

    const rest = readMarkdown(text.slice(this.done.length));
    const last = rest.findLastIndex(({ type }) => type !== 'space');
    for (const token of rest.slice(0, Math.max(0, last))) {
      this.done += token.raw;
      if (token.type !== 'space') this.doneBlocks = [...this.doneBlocks, token as MarkedToken];
    }
    return [...this.doneBlocks, ...blocksOf(closeMarks(text.slice(this.done.length)))];
  }
}

function blocksOf(text: string): MarkedToken[] {
  return readMarkdown(text).filter(({ type }) => type !== 'space') as MarkedToken[];
}
