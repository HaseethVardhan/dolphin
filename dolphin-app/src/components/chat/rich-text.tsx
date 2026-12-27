import { type ExternalPathString, Link } from 'expo-router';
import type { MarkedToken, Token, Tokens } from 'marked';
import { memo, useMemo, useState } from 'react';
import { Text as NativeText, View, type ViewStyle } from 'react-native';
import { withUniwind } from 'uniwind';

import { CodeBlock } from '@/components/chat/code-block';
import { DataTable } from '@/components/chat/data-table';
import { FreshWord } from '@/components/chat/fresh-word';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { safeLink } from '@/lib/markdown/links';
import { inline, isLineBreak, isRightToLeft } from '@/lib/markdown/plain-text';
import { MarkdownReader } from '@/lib/markdown/reader';

const StyledLink = withUniwind(Link);
/** Lists and quotes in each other. What lies deeper is shown as it was written. */
const DEEPEST = 8;
/** Words before these have faded in, and go back to being one piece of text. */
const FRESH_WORDS = 14;

interface RichTextProps {
  text: string;
  /** More of it will come, so it may stop in the middle of anything. */
  isGrowing?: boolean;
  /** Its last words fade in. */
  isFresh?: boolean;
}

/** Shows Markdown, also while it is written. */
export function RichText({ text, isGrowing = false, isFresh = false }: RichTextProps) {
  const [reader] = useState(() => new MarkdownReader());
  const blocks = useMemo(() => reader.read(text, !isGrowing), [reader, text, isGrowing]);

  return <Blocks tokens={blocks} isFresh={isFresh} depth={0} level={0} />;
}

interface BlocksProps {
  tokens: Token[];
  isFresh: boolean;
  /** How many lists it is in. */
  depth: number;
  /** How many lists and quotes it is in. */
  level: number;
}

function Blocks({ tokens, isFresh, depth, level }: BlocksProps) {
  const blocks = tokens.filter(
    ({ type }) => type !== 'space' && type !== 'checkbox' && type !== 'def',
  );
  return (
    <View className={depth > 0 ? 'gap-1' : 'gap-2.5'}>
      {blocks.map((token, index) => (
        <Block
          key={index}
          token={token as MarkedToken}
          isFirst={index === 0}
          // The last words of the one before may still be on their way in.
          isFresh={isFresh && index >= blocks.length - 2}
          depth={depth}
          level={level}
        />
      ))}
    </View>
  );
}

interface BlockProps {
  token: MarkedToken;
  isFirst: boolean;
  isFresh: boolean;
  depth: number;
  level: number;
}

const Block = memo(
  function Block({ token, isFirst, isFresh, depth, level }: BlockProps) {
    if (level >= DEEPEST && (token.type === 'list' || token.type === 'blockquote')) {
      return (
        <Text selectable variant="message" className="web:wrap-anywhere">
          {token.raw}
        </Text>
      );
    }
    switch (token.type) {
      case 'heading':
        return (
          <Text
            accessibilityRole="header"
            selectable
            variant={token.depth <= 2 ? 'title' : 'message'}
            className={cn(
              'font-semibold',
              token.depth <= 2 && 'text-[17px] leading-6',
              !isFirst && 'mt-2',
            )}>
            <Inline tokens={token.tokens} isFresh={isFresh} />
          </Text>
        );
      case 'list':
        return <List list={token} isFresh={isFresh} depth={depth} level={level} />;
      case 'code':
        return <CodeBlock code={token.text} info={token.lang} />;
      case 'blockquote':
        return (
          <View className="flex-row gap-3" style={directionOf(token.raw)}>
            <View className="w-[3px] rounded-full bg-border-strong" />
            <View className="shrink">
              <Blocks tokens={token.tokens} isFresh={isFresh} depth={0} level={level + 1} />
            </View>
          </View>
        );
      case 'table':
        return (
          <DataTable
            table={token}
            renderInline={(tokens) => <Inline tokens={tokens} isFresh={false} />}
          />
        );
      case 'hr':
        return <View className="my-1.5 h-px bg-border" />;
      default:
        return (
          <Text selectable variant="message" className="tabular-nums web:wrap-anywhere">
            <Inline tokens={[token]} isFresh={isFresh} />
          </Text>
        );
    }
  },
  (previous, next) =>
    previous.token.raw === next.token.raw &&
    previous.isFresh === next.isFresh &&
    previous.isFirst === next.isFirst,
);

/** The mark of a line stands where its words begin. */
function directionOf(text: string): ViewStyle | undefined {
  return isRightToLeft(text) ? { direction: 'rtl' } : undefined;
}

function List({
  list,
  isFresh,
  depth,
  level,
}: Omit<BlockProps, 'token' | 'isFirst'> & { list: Tokens.List }) {
  const start = Number(list.start);
  const digits = list.ordered ? String(start + list.items.length - 1).length : 0;

  return (
    <View role="list" className="gap-1">
      {list.items.map((item, index) => (
        <View key={index} role="listitem" className="flex-row" style={directionOf(item.text)}>
          {item.task ? (
            <Checkbox isChecked={item.checked ?? false} />
          ) : list.ordered ? (
            <View className="pe-1.5" style={{ minWidth: 13 + digits * 9 }}>
              <Text tone="soft" className="tabular-nums">
                {start + index}.
              </Text>
            </View>
          ) : (
            <View
              aria-hidden
              className={cn(
                'ms-1 me-3 mt-[9px] size-[5px] rounded-full',
                depth === 0 ? 'bg-control' : 'border border-control',
              )}
            />
          )}
          {/* It must not grow, or a bubble would be as wide as it can be. */}
          <View className="shrink">
            <Blocks
              tokens={item.tokens}
              isFresh={isFresh && index >= list.items.length - 2}
              depth={depth + 1}
              level={level + 1}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Shows what the list says. It is not there to be pressed. */
function Checkbox({ isChecked }: { isChecked: boolean }) {
  return (
    <View
      accessibilityLabel={isChecked ? 'Done' : 'Not done'}
      accessibilityRole="image"
      className={cn(
        'me-2.5 mt-[3px] size-4 items-center justify-center rounded-[5px] border',
        isChecked ? 'border-primary bg-primary' : 'border-control',
      )}>
      {isChecked ? <Icon name="check" size={11} className="text-primary-foreground" /> : null}
    </View>
  );
}

interface InlineProps {
  tokens: Token[];
  isFresh: boolean;
}

function Inline({ tokens, isFresh }: InlineProps) {
  return tokens.map((token, index) => (
    <InlineToken key={index} token={token as MarkedToken} isFresh={isFresh} />
  ));
}

function InlineToken({ token, isFresh }: { token: MarkedToken; isFresh: boolean }) {
  switch (token.type) {
    case 'strong':
      return (
        <NativeText className="font-semibold">
          <Inline tokens={token.tokens} isFresh={isFresh} />
        </NativeText>
      );
    case 'em':
      return (
        <NativeText className="italic">
          <Inline tokens={token.tokens} isFresh={isFresh} />
        </NativeText>
      );
    case 'del':
      return (
        <NativeText className="line-through">
          <Inline tokens={token.tokens} isFresh={isFresh} />
        </NativeText>
      );
    case 'codespan':
      return (
        <NativeText className="bg-accent font-mono text-[14px] web:rounded-md web:px-1.5 web:py-0.5">
          {token.text}
        </NativeText>
      );
    case 'link': {
      const words = <Inline tokens={token.tokens} isFresh={isFresh} />;
      const link = safeLink(token.href, inline(token.tokens));
      if (!link) return words;
      return (
        <>
          <StyledLink
            href={link.href as ExternalPathString}
            target="_blank"
            className="font-medium underline decoration-control web:underline-offset-4 web:transition-colors web:duration-150 web:hover:decoration-foreground">
            {link.site ? <Words text={link.site} isFresh={isFresh} /> : words}
          </StyledLink>
          {link.leadsTo ? ` (${link.leadsTo})` : null}
        </>
      );
    }
    case 'br':
      return '\n';
    case 'html':
      return isLineBreak(token) ? '\n' : token.raw;
    case 'checkbox':
      return null;
    case 'paragraph':
      return <Inline tokens={token.tokens} isFresh={isFresh} />;
    case 'text':
      return token.tokens ? (
        <Inline tokens={token.tokens} isFresh={isFresh} />
      ) : (
        <Words text={token.text} isFresh={isFresh} />
      );
    default:
      return 'text' in token ? token.text : token.raw;
  }
}

function Words({ text, isFresh }: { text: string; isFresh: boolean }) {
  const words = text.match(/\s*\S+|\s+$/g) ?? [];
  // Words that were there before a pause have been seen, and must not fade in again.
  const [seen, setSeen] = useState(isFresh ? 0 : words.length);
  if (!isFresh && seen !== words.length) setSeen(words.length);
  if (!isFresh) return text;

  const settled = Math.min(words.length, Math.max(seen, words.length - FRESH_WORDS));
  return (
    <>
      {words.slice(0, settled).join('')}
      {words.slice(settled).map((word, index) => (
        <FreshWord key={settled + index}>{word}</FreshWord>
      ))}
    </>
  );
}
