import ArrowUp from 'lucide-react-native/icons/arrow-up';
import Square from 'lucide-react-native/icons/square';
import { useState } from 'react';
import {
  Platform,
  StyleSheet,
  TextInput,
  type TextInputKeyPressEvent,
  type TextStyle,
  View,
} from 'react-native';

import { IconButton } from '@/components/chat/controls';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

interface ComposerProps {
  isWorking: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}

const HAS_KEYBOARD =
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

const webInputStyle = {
  fieldSizing: 'content',
  outlineStyle: 'none',
} as unknown as TextStyle;

export function Composer({ isWorking, onSend, onStop }: ComposerProps) {
  const theme = useTheme();
  const [text, setText] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const trimmedText = text.trim();

  function handleSend() {
    if (trimmedText) {
      onSend(trimmedText);
      setText('');
    }
  }

  function handleKeyPress(event: TextInputKeyPressEvent) {
    const { key, shiftKey, isComposing } = event.nativeEvent as unknown as KeyboardEvent;
    if (HAS_KEYBOARD && key === 'Enter' && !shiftKey && !isComposing) {
      event.preventDefault();
      handleSend();
    }
  }

  return (
    <View style={styles.wrapper}>
      <View
        style={[
          styles.field,
          {
            backgroundColor: theme.background,
            borderColor: isFocused ? theme.textSecondary : theme.line,
          },
        ]}>
        <TextInput
          accessibilityLabel="Message Dolphin"
          autoFocus={HAS_KEYBOARD}
          multiline
          onBlur={() => setIsFocused(false)}
          onChangeText={setText}
          onFocus={() => setIsFocused(true)}
          onKeyPress={handleKeyPress}
          placeholder="Ask in any language"
          placeholderTextColor={theme.textSecondary}
          style={[styles.input, { color: theme.text }, Platform.OS === 'web' && webInputStyle]}
          {...(Platform.OS === 'web' && { rows: 1 })}
          value={text}
        />
        {isWorking && !trimmedText ? (
          <IconButton icon={Square} isFilled isSolid label="Stop" onPress={onStop} />
        ) : (
          <IconButton
            icon={ArrowUp}
            disabled={!trimmedText}
            isFilled
            label="Send"
            onPress={handleSend}
          />
        )}
      </View>
      <ThemedText themeColor="textSecondary" style={styles.note}>
        Dolphin can make mistakes. Chats are not saved yet.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingTop: 8,
    gap: 8,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 6,
    paddingLeft: 18,
    borderRadius: 25,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    minHeight: 36,
    maxHeight: 156,
    paddingTop: 8,
    paddingBottom: 8,
    paddingRight: 8,
    fontSize: 16,
  },
  note: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: 400,
    textAlign: 'center',
  },
});
