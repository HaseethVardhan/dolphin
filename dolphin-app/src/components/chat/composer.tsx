import { useState } from 'react';
import { Platform, TextInput, type TextInputKeyPressEvent, View } from 'react-native';

import { IconButton } from '@/components/ui/button';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

interface ComposerProps {
  isWorking: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}

const HAS_KEYBOARD =
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

export function Composer({ isWorking, onSend, onStop }: ComposerProps) {
  const [text, setText] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const trimmedText = text.trim();
  const canStop = isWorking && !trimmedText;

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
    <View className="gap-2 pt-2">
      <View
        className={cn(
          'flex-row items-end rounded-2xl border bg-card p-[5px] pl-3.5',
          'web:ring-0 web:ring-foreground/10 web:transition-[border-color,box-shadow] web:duration-200',
          isFocused ? 'border-control web:ring-3' : 'border-border-strong',
        )}>
        <TextInput
          accessibilityLabel="Message Dolphin"
          autoFocus={HAS_KEYBOARD}
          multiline
          onBlur={() => setIsFocused(false)}
          onChangeText={setText}
          onFocus={() => setIsFocused(true)}
          onKeyPress={handleKeyPress}
          placeholder="Ask in any language"
          placeholderTextColorClassName="accent-muted-foreground"
          className="max-h-[156px] min-h-9 flex-1 py-2 pr-2 font-sans text-[16px] text-foreground web:field-sizing-content web:resize-none web:outline-none"
          {...(Platform.OS === 'web' && { rows: 1 })}
          value={text}
        />
        <IconButton
          icon={canStop ? 'stop' : 'arrowUp'}
          variant="primary"
          disabled={!canStop && !trimmedText}
          label={canStop ? 'Stop' : 'Send'}
          onPress={canStop ? onStop : handleSend}
        />
      </View>
      <Text variant="note" tone="soft" className="text-center web:text-balance">
        Dolphin can make mistakes. Chats are not saved yet.
      </Text>
    </View>
  );
}
