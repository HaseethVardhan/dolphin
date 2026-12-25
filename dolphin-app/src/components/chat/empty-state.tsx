import type { LucideIcon } from 'lucide-react-native';
import Clock from 'lucide-react-native/icons/clock';
import Languages from 'lucide-react-native/icons/languages';
import ListTodo from 'lucide-react-native/icons/list-todo';
import Mail from 'lucide-react-native/icons/mail';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

const SUGGESTIONS: { icon: LucideIcon; text: string }[] = [
  { icon: Mail, text: 'Write a note telling Rohan Friday works' },
  { icon: Clock, text: 'What time is it in London right now?' },
  { icon: Languages, text: 'Say “see you tomorrow” in Marathi' },
  { icon: ListTodo, text: 'Kal ke liye ek study plan banao' },
];

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5 || hour >= 17) return 'Good evening.';
  return hour < 12 ? 'Good morning.' : 'Good afternoon.';
}

interface EmptyStateProps {
  isRoomy: boolean;
  onPick: (text: string) => void;
}

export function EmptyState({ isRoomy, onPick }: EmptyStateProps) {
  const theme = useTheme();
  const [title] = useState(greeting);

  return (
    <ScrollView
      contentContainerStyle={[styles.content, isRoomy && styles.contentRoomy]}
      keyboardShouldPersistTaps="handled">
      <View>
        <ThemedText accessibilityRole="header" style={[styles.title, isRoomy && styles.titleRoomy]}>
          {title}
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={[styles.title, isRoomy && styles.titleRoomy]}>
          What should we get done?
        </ThemedText>
      </View>
      <View>
        {SUGGESTIONS.map(({ icon: Icon, text }, index) => (
          <Pressable
            key={text}
            accessibilityRole="button"
            onPress={() => onPick(text)}
            style={({ pressed, hovered }) => [
              styles.suggestion,
              index > 0 && { borderTopWidth: 1, borderTopColor: theme.line },
              (pressed || hovered) && { opacity: 0.6 },
            ]}>
            <Icon color={theme.textSecondary} size={18} strokeWidth={1.75} />
            <ThemedText style={styles.suggestionText}>{text}</ThemedText>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingVertical: 24,
    gap: 28,
  },
  contentRoomy: {
    justifyContent: 'center',
    gap: 36,
  },
  title: {
    fontSize: 30,
    lineHeight: 37,
    fontWeight: 500,
    letterSpacing: -0.7,
  },
  titleRoomy: {
    fontSize: 38,
    lineHeight: 46,
    letterSpacing: -1.1,
  },
  suggestion: {
    minHeight: 52,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  suggestionText: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: 400,
  },
});
