import { View } from 'react-native';

import { shortcutLabel } from '@/hooks/use-shortcut';
import { Text } from '@/components/ui/text';
import { SHORTCUTS } from '@/lib/shortcuts';

const LISTED = ['commands', 'approve', 'pause', 'menu'] as const;

/** All shortcuts there are, on a computer. */
export function KeyboardCard() {
  const rows = [
    ...LISTED.map((id) => ({ label: SHORTCUTS[id].label, keys: shortcutLabel(id) })),
    { label: 'Send the message', keys: '↵' },
    { label: 'Start a new line', keys: 'Shift ↵' },
  ];
  if (rows[0].keys === null) return null;

  return (
    <View className="gap-2 rounded-[20px] border border-border bg-card p-4">
      <Text level={2} variant="title">
        Keyboard shortcuts
      </Text>
      <View>
        {rows.map(({ label, keys }) => (
          <View key={label} className="min-h-9 flex-row items-center justify-between gap-4">
            <Text variant="small" tone="soft">
              {label}
            </Text>
            {/* Read out as words after the label. */}
            <Text variant="note" accessibilityLabel={keys ?? undefined}>
              {keys}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
