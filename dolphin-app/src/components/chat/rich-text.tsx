import { type ExternalPathString, Link } from 'expo-router';
import { lexer, type MarkedToken, type Token, type Tokens } from 'marked';
import { memo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const WEB_LINK = /^https?:\/\//i;

export function toPlainText(text: string): string {
  return text.replace(/\*\*|`+|^#+\s+/gm, '');
}

export function RichText({ text }: { text: string }) {
  return <Blocks tokens={lexer(text)} />;
}

function Blocks({ tokens }: { tokens: Token[] }) {
  return (
    <View style={styles.blocks}>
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
    const theme = useTheme();

    switch (token.type) {
      case 'heading':
        return (
          <ThemedText
            accessibilityRole="header"
            selectable
            style={token.depth <= 2 ? styles.heading : styles.subheading}>
            <Inline tokens={token.tokens} />
          </ThemedText>
        );
      case 'list':
        return <List list={token} />;
      case 'code':
        return (
          <ThemedView type="backgroundElement" style={styles.codeBlock}>
            <ScrollView horizontal contentContainerStyle={styles.codeContent}>
              <ThemedText selectable style={styles.code}>
                {token.text}
              </ThemedText>
            </ScrollView>
          </ThemedView>
        );
      case 'blockquote':
        return (
          <View style={[styles.quote, { borderLeftColor: theme.line }]}>
            <Blocks tokens={token.tokens} />
          </View>
        );
      case 'table':
        return <Table table={token} />;
      case 'hr':
        return <ThemedView type="line" style={styles.rule} />;
      case 'def':
        return null;
      default:
        return (
          <ThemedText selectable style={styles.body}>
            <Inline tokens={[token]} />
          </ThemedText>
        );
    }
  },
  (previous, next) => previous.token.raw === next.token.raw,
);

function List({ list }: { list: Tokens.List }) {
  return (
    <View style={styles.list}>
      {list.items.map((item, index) => (
        <View key={index} style={styles.listItem}>
          <ThemedText themeColor="textSecondary" style={[styles.body, styles.marker]}>
            {list.ordered ? `${Number(list.start) + index}.` : '•'}
          </ThemedText>
          <View style={styles.listContent}>
            <Blocks tokens={item.tokens} />
          </View>
        </View>
      ))}
    </View>
  );
}

function Table({ table }: { table: Tokens.Table }) {
  const theme = useTheme();

  return (
    <ScrollView horizontal>
      <View>
        {[table.header, ...table.rows].map((row, rowIndex) => (
          <View key={rowIndex} style={[styles.row, { borderBottomColor: theme.line }]}>
            {row.map((cell, cellIndex) => (
              <ThemedText
                key={cellIndex}
                selectable
                type={rowIndex === 0 ? 'smallBold' : 'smallRegular'}
                style={styles.cell}>
                <Inline tokens={cell.tokens} />
              </ThemedText>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function Inline({ tokens }: { tokens: Token[] }) {
  return tokens.map((token, index) => <InlineToken key={index} token={token as MarkedToken} />);
}

function InlineToken({ token }: { token: MarkedToken }) {
  const theme = useTheme();

  switch (token.type) {
    case 'strong':
      return (
        <Text style={styles.strong}>
          <Inline tokens={token.tokens} />
        </Text>
      );
    case 'em':
      return (
        <Text style={styles.emphasis}>
          <Inline tokens={token.tokens} />
        </Text>
      );
    case 'del':
      return (
        <Text style={styles.deleted}>
          <Inline tokens={token.tokens} />
        </Text>
      );
    case 'codespan':
      return (
        <Text style={[styles.code, { backgroundColor: theme.backgroundElement }]}>
          {token.text}
        </Text>
      );
    case 'link':
      return WEB_LINK.test(token.href) ? (
        <Link
          href={token.href as ExternalPathString}
          target="_blank"
          style={[styles.link, { color: theme.accent }]}>
          <Inline tokens={token.tokens} />
        </Link>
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

const styles = StyleSheet.create({
  blocks: {
    gap: 12,
  },
  heading: {
    fontSize: 19,
    lineHeight: 26,
    fontWeight: 600,
  },
  subheading: {
    fontSize: 16,
    lineHeight: 25,
    fontWeight: 600,
  },
  body: {
    fontSize: 16,
    lineHeight: 25,
    fontWeight: 400,
    fontVariant: ['tabular-nums'],
  },
  strong: {
    fontWeight: 600,
  },
  emphasis: {
    fontStyle: 'italic',
  },
  deleted: {
    textDecorationLine: 'line-through',
  },
  link: {
    textDecorationLine: 'underline',
  },
  list: {
    gap: 6,
  },
  listItem: {
    flexDirection: 'row',
  },
  marker: {
    minWidth: 20,
    paddingRight: 6,
  },
  listContent: {
    flex: 1,
  },
  codeBlock: {
    borderRadius: 12,
  },
  codeContent: {
    padding: 14,
  },
  code: {
    fontFamily: Fonts.mono,
    fontSize: 14,
    lineHeight: 21,
    fontWeight: 400,
  },
  quote: {
    paddingLeft: 14,
    borderLeftWidth: 2,
  },
  rule: {
    height: 1,
  },
  row: {
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  cell: {
    width: 148,
    paddingVertical: 8,
    paddingRight: 12,
  },
});
