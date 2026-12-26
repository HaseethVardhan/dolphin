import { View } from 'react-native';

import { SideScroller } from '@/components/chat/side-scroller';
import { CopyButton } from '@/components/ui/copy-button';
import { Text } from '@/components/ui/text';

const LANGUAGES: Record<string, string> = {
  bash: 'Terminal',
  c: 'C',
  cpp: 'C++',
  cs: 'C#',
  css: 'CSS',
  csv: 'CSV',
  html: 'HTML',
  js: 'JavaScript',
  javascript: 'JavaScript',
  json: 'JSON',
  jsx: 'JSX',
  php: 'PHP',
  py: 'Python',
  sh: 'Terminal',
  shell: 'Terminal',
  sql: 'SQL',
  ts: 'TypeScript',
  tsx: 'TSX',
  typescript: 'TypeScript',
  xml: 'XML',
  yaml: 'YAML',
  yml: 'YAML',
  zsh: 'Terminal',
};
/** How wide a letter of the code is. */
const CHARACTER = 8.45;
const NO_LANGUAGE = new Set(['', 'text', 'txt', 'plain', 'plaintext']);

/** The words after the ticks, of which the first is the language. */
function titleOf(info = ''): string {
  const name = info.trim().split(/\s/)[0].toLowerCase();
  if (NO_LANGUAGE.has(name)) return 'Text';
  return LANGUAGES[name] ?? name.charAt(0).toUpperCase() + name.slice(1);
}

/** Something to take along as it is, so it can always be copied without the words around it. */
export function CodeBlock({ code, info }: { code: string; info?: string }) {
  const longest = Math.max(...code.split('\n').map((line) => line.length));

  return (
    <View
      className="max-w-full overflow-hidden rounded-[20px] border border-border bg-card"
      // As wide as its lines, and as the room allows.
      style={{
        width: Math.max(280, Math.ceil(longest * CHARACTER) + 36),
        borderCurve: 'continuous',
      }}>
      <View className="h-10 flex-row items-center justify-between border-b border-border pl-4 pr-1">
        <Text variant="note" tone="soft">
          {titleOf(info)}
        </Text>
        <CopyButton label="Copy" getText={() => code} />
      </View>
      <SideScroller
        label="Code"
        className="rounded-b-[20px]"
        contentContainerClassName="px-4 py-3.5">
        <Text selectable variant="code">
          {code}
        </Text>
      </SideScroller>
    </View>
  );
}
