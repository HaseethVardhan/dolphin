import type { MarkedToken, Token, Tokens } from 'marked';

import { readMarkdown } from '@/lib/markdown/read-markdown';

/** The words without the marks, for pasting somewhere that does not know Markdown. */
export function toPlainText(text: string): string {
  return blocks(readMarkdown(text), '\n\n').trim();
}

function blocks(tokens: Token[], between: string): string {
  return tokens
    .filter(({ type }) => type !== 'space' && type !== 'def' && type !== 'checkbox')
    .map((token) => block(token as MarkedToken))
    .join(between);
}

function block(token: MarkedToken): string {
  switch (token.type) {
    case 'code':
      return token.text;
    case 'blockquote':
      return blocks(token.tokens, '\n\n');
    case 'list':
      return token.items.map((item, index) => listItem(token, item, index)).join('\n');
    case 'table':
      // Tabs, because a spreadsheet puts them in cells.
      return [token.header, ...token.rows]
        .map((row) => row.map(({ tokens }) => inline(tokens).replaceAll('\n', ' ')).join('\t'))
        .join('\n');
    case 'hr':
      return '---';
    default:
      return inline([token]);
  }
}

function listItem({ ordered, start }: Tokens.List, item: Tokens.ListItem, index: number): string {
  const mark = ordered ? `${Number(start) + index}. ` : '- ';
  const box = item.task ? (item.checked ? '[x] ' : '[ ] ') : '';
  return mark + box + blocks(item.tokens, '\n').replaceAll('\n', `\n${' '.repeat(mark.length)}`);
}

/** What the reader sees of a line. */
export function inline(tokens: Token[]): string {
  return tokens
    .map((token) => {
      const { type, text = '', tokens: inner, href } = token as Tokens.Generic;
      if (type === 'br' || isLineBreak(token)) return '\n';
      if (type === 'checkbox') return '';
      const words: string = inner ? inline(inner) : text;
      const isNamedLink = type === 'link' && href !== words && !href.endsWith(`:${words}`);
      return isNamedLink ? `${words} (${href})` : words;
    })
    .join('');
}

/** Models use this one HTML tag, to break a line in a table. */
export function isLineBreak({ type, raw }: Token): boolean {
  return type === 'html' && /^<br\s*\/?>\s*$/i.test(raw);
}

/** Goes by the first letter, as browsers do. Urdu, Arabic and Hebrew are written from the right. */
export function isRightToLeft(text: string): boolean {
  const [first = ''] = /\p{L}/u.exec(text) ?? [];
  return /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(first);
}
