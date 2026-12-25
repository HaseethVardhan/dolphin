import { type ExternalPathString, Link } from 'expo-router';
import { lexer, type MarkedToken, type Token, type Tokens } from 'marked';
import { memo } from 'react';
import { ScrollView, type ScrollViewProps, Text as NativeText, View } from 'react-native';
import { withUniwind } from 'uniwind';

import { cn, FOCUS_RING_INSET } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

const StyledLink = withUniwind(Link);
const WEB_LINK = /^https?:\/\//i;

export function toPlainText(text: string): string {
  return text.replace(/\*\*|`+|^#+\s+/gm, '');
}

export function RichText({ text }: { text: string }) {
  return <Blocks tokens={lexer(text)} />;
}

function Blocks({ tokens }: { tokens: Token[] }) {
  return (
    <View className="gap-3">
      {tokens
        .filter((token) => token.type !== 'space')
        .map((token, index) => (
          <Block key={index} token={token as MarkedToken} />
        ))}
    </View>
  );
}

const Block = memo(
  function Block({ token }: { token: MarkedToken }) {
    switch (token.type) {
      case 'heading':
        return (
          <Text
            accessibilityRole="header"
            selectable
            variant={token.depth <= 2 ? 'heading' : 'subheading'}>
            <Inline tokens={token.tokens} />
          </Text>
        );
      case 'list':
        return <List list={token} />;
      case 'code':
        return (
          <View className="rounded-xl border border-border bg-card">
            <SideScroller label="Code" className="rounded-xl" contentContainerClassName="p-3.5">
              <Text selectable variant="code">
                {token.text}
              </Text>
            </SideScroller>
          </View>
        );
      case 'blockquote':
        return (
          <View className="border-l-2 border-border pl-3.5">
            <Blocks tokens={token.tokens} />
          </View>
        );
      case 'table':
        return <Table table={token} />;
      case 'hr':
        return <View className="h-px bg-border" />;
      case 'def':
        return null;
      default:
        return (
          <Text selectable className="tabular-nums web:wrap-anywhere">
            <Inline tokens={[token]} />
          </Text>
        );
    }
  },
  (previous, next) => previous.token.raw === next.token.raw,
);

/** Focusable, so a keyboard can scroll content that is wider than the screen. */
function SideScroller({ label, className, ...props }: ScrollViewProps & { label: string }) {
  return (
    <ScrollView
      horizontal
      aria-label={label}
      role="group"
      tabIndex={0}
      className={cn(FOCUS_RING_INSET, className)}
      {...props}
    />
  );
}

function List({ list }: { list: Tokens.List }) {
  return (
    <View className="gap-1.5">
      {list.items.map((item, index) => (
        <View key={index} className="flex-row">
          <Text tone="soft" className="min-w-5 pr-1.5 tabular-nums">
            {list.ordered ? `${Number(list.start) + index}.` : '•'}
          </Text>
          <View className="flex-1">
            <Blocks tokens={item.tokens} />
          </View>
        </View>
      ))}
    </View>
  );
}

function Table({ table }: { table: Tokens.Table }) {
  return (
    <SideScroller label="Table">
      <View>
        {[table.header, ...table.rows].map((row, rowIndex) => (
          <View key={rowIndex} className="flex-row border-b border-border">
            {row.map((cell, cellIndex) => (
              <Text
                key={cellIndex}
                selectable
                variant={rowIndex === 0 ? 'label' : 'small'}
                className="w-[148px] py-2 pr-3 tabular-nums">
                <Inline tokens={cell.tokens} />
              </Text>
            ))}
          </View>
        ))}
      </View>
    </SideScroller>
  );
}

function Inline({ tokens }: { tokens: Token[] }) {
  return tokens.map((token, index) => <InlineToken key={index} token={token as MarkedToken} />);
}

function InlineToken({ token }: { token: MarkedToken }) {
  switch (token.type) {
    case 'strong':
      return (
        <NativeText className="font-semibold">
          <Inline tokens={token.tokens} />
        </NativeText>
      );
    case 'em':
      return (
        <NativeText className="italic">
          <Inline tokens={token.tokens} />
        </NativeText>
      );
    case 'del':
      return (
        <NativeText className="line-through">
          <Inline tokens={token.tokens} />
        </NativeText>
      );
    case 'codespan':
      return (
        <NativeText className="bg-accent font-mono text-[14px] web:rounded web:px-1 web:py-0.5">
          {token.text}
        </NativeText>
      );
    case 'link':
      return WEB_LINK.test(token.href) ? (
        <StyledLink
          href={token.href as ExternalPathString}
          target="_blank"
          className="font-medium underline decoration-control web:underline-offset-2">
          <Inline tokens={token.tokens} />
        </StyledLink>
      ) : (
        <Inline tokens={token.tokens} />
      );
    case 'br':
      return '\n';
    case 'checkbox':
      return token.checked ? '☑ ' : '☐ ';
    case 'paragraph':
      return <Inline tokens={token.tokens} />;
    case 'text':
      return token.tokens ? <Inline tokens={token.tokens} /> : token.text;
    default:
      return 'text' in token ? token.text : token.raw;
  }
}
