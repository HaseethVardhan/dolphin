import { useState } from 'react';
import { Platform, TextInput, type TextInputKeyPressEvent, View } from 'react-native';

import { IconButton, type IconButtonProps } from '@/components/ui/button';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { ReplyStatus } from '@/lib/chat/types';

interface ComposerProps {
  isReady: boolean;
  replyStatus: ReplyStatus | null;
  onSend: (text: string) => void;
  onPause: () => void;
  onResume: () => void;
}

/** The server allows the same. */
const MAX_LENGTH = 20_000;

const HAS_KEYBOARD =
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

export function Composer({ isReady, replyStatus, onSend, onPause, onResume }: ComposerProps) {
  const [text, setText] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const trimmedText = text.trim();
  const excess = trimmedText.length - MAX_LENGTH;
  const canSend = isReady && trimmedText !== '' && excess <= 0;

  function handleSend() {
    if (canSend) {
      onSend(trimmedText);
      setText('');
    }
  }

  /** One button for the whole chat: it always does what makes sense now. */
  function mainAction(): Pick<IconButtonProps, 'icon' | 'label' | 'onPress' | 'disabled'> {
    if (!trimmedText && replyStatus === 'working') {
      return { icon: 'pause', label: 'Pause', onPress: onPause };
    }
    if (!trimmedText && replyStatus === 'paused') {
      return { icon: 'play', label: 'Resume', onPress: onResume };
    }
    return { icon: 'arrowUp', label: 'Send', onPress: handleSend, disabled: !canSend };
  }

  function handleKeyPress(event: TextInputKeyPressEvent) {
    const { key, keyCode, shiftKey, isComposing } = event.nativeEvent as unknown as KeyboardEvent;
    // Safari says with the key code alone that Enter only picked a suggested word.
    const isPickingWord = isComposing || keyCode === 229;
    if (HAS_KEYBOARD && key === 'Enter' && !shiftKey && !isPickingWord) {
      event.preventDefault();
      handleSend();
    }
  }

  return (
    <View className="gap-2 pt-2">
      <View
        className={cn(
          'flex-row items-end rounded-3xl border bg-card p-[5px] pl-4.5',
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
        <IconButton variant="primary" {...mainAction()} />
      </View>
      {excess > 0 ? (
        <Text
          accessibilityLiveRegion="polite"
          variant="note"
          tone="destructive"
          className="text-center tabular-nums">
          Too long to send. Shorten it by {excess.toLocaleString()} characters.
        </Text>
      ) : (
        <Text variant="note" tone="soft" className="text-center web:text-balance">
          Dolphin can make mistakes. Check anything that matters.
        </Text>
      )}
    </View>
  );
}
