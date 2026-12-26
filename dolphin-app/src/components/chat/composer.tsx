import { type ComponentRef, memo, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, TextInput, type TextInputKeyPressEvent, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { SEND_BUTTON_ID } from '@/components/chat/take-off';
import { IconButton, type IconButtonProps } from '@/components/ui/button';
import { Glass } from '@/components/ui/glass';
import { EASE_OUT, Reveal, SPRING } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import type { ReplyStatus } from '@/lib/chat/types';
import { forgetFirstTask, readFirstTask } from '@/lib/first-task';

interface ComposerProps {
  isReady: boolean;
  replyStatus: ReplyStatus | null;
  onSend: (text: string) => void;
  onPause: () => void;
  onResume: () => void;
  isOnCall: boolean;
  onCall: () => void;
  onHangUp: () => void;
}

/** The server allows the same. */
const MAX_LENGTH = 20_000;
/** The button is 36px in 8px of space, so its curve runs along the corner of the glass. */
const RADIUS = 26;
const LINE_HEIGHT = 40;

/**
 * iOS puts all the extra room of a line height above the text, and Android none of it around the
 * placeholder. So there the text keeps its own height, 1.22 of its size, with the same room around it.
 */
const CENTERED = Platform.OS !== 'web' && {
  paddingVertical: (LINE_HEIGHT - 16 * 1.22) / 2,
  includeFontPadding: false,
  textAlignVertical: 'center' as const,
};

const HAS_KEYBOARD =
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/** Remembered, because the screen renders again with each word of a reply. */
export const Composer = memo(function Composer({
  isReady,
  replyStatus,
  onSend,
  onPause,
  onResume,
  isOnCall,
  onCall,
  onHangUp,
}: ComposerProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const isMotionReduced = useReducedMotion();
  // A visitor can type their first task before they have an account.
  const [text, setText] = useState(readFirstTask);
  const [isFocused, setIsFocused] = useState(false);
  const [height, setHeight] = useState(LINE_HEIGHT);
  const trimmedText = text.trim();
  const excess = trimmedText.length - MAX_LENGTH;
  const canSend = isReady && trimmedText !== '' && excess <= 0;

  useEffect(forgetFirstTask, []);

  function handleSend() {
    if (canSend) {
      onSend(trimmedText);
      setText('');
    }
  }

  /** One button for the whole chat: it always does what makes sense now, or stays away. */
  function mainAction(): Pick<IconButtonProps, 'icon' | 'label' | 'onPress' | 'disabled'> {
    if (!trimmedText && replyStatus === 'working') {
      return { icon: 'pause', label: 'Pause', onPress: onPause };
    }
    if (!trimmedText && replyStatus === 'paused') {
      return { icon: 'play', label: 'Resume', onPress: onResume };
    }
    if (!trimmedText && isOnCall) return { icon: 'hangUp', label: 'Hang up', onPress: onHangUp };
    if (!trimmedText) return { icon: 'phone', label: 'Call Dolphin', onPress: onCall, disabled: !isReady };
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

  const action = mainAction();
  const isButtonShown = !action.disabled || trimmedText !== '';

  return (
    <View>
      <Glass radius={RADIUS} isFocused={isFocused}>
        <Pressable
          accessible={false}
          onPress={() => inputRef.current?.focus()}
          tabIndex={-1}
          className="flex-row items-end py-[5px] pl-5 pr-[7px] web:cursor-text web:outline-none">
          <Animated.View
            style={[
              { flex: 1, height, overflow: 'hidden' },
              !isMotionReduced && {
                transitionProperty: 'height',
                transitionDuration: '200ms',
                transitionTimingFunction: EASE_OUT,
              },
            ]}>
            <TextInput
              ref={inputRef}
              accessibilityLabel="Message Dolphin"
              autoFocus={HAS_KEYBOARD}
              multiline
              onBlur={() => setIsFocused(false)}
              onChangeText={setText}
              onFocus={() => setIsFocused(true)}
              onKeyPress={handleKeyPress}
              onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
              placeholder="Ask in any language"
              placeholderTextColorClassName="accent-muted-foreground"
              className="absolute inset-x-0 top-0 max-h-[168px] min-h-10 pr-3 font-sans text-[16px] text-foreground web:py-2 web:leading-6 web:field-sizing-content web:resize-none web:caret-foreground web:outline-none"
              {...(Platform.OS === 'web' && { rows: 1 })}
              {...(Platform.OS === 'ios' && { selectionColorClassName: 'accent-foreground' })}
              style={CENTERED}
              value={text}
            />
          </Animated.View>
          <Animated.View
            nativeID={SEND_BUTTON_ID}
            pointerEvents={isButtonShown ? 'auto' : 'none'}
            style={[
              { marginVertical: 2 },
              { opacity: isButtonShown ? 1 : 0, transform: [{ scale: isButtonShown ? 1 : 0.5 }] },
              !isMotionReduced && {
                transitionProperty: ['opacity', 'transform'],
                transitionDuration: isButtonShown ? ['160ms', '420ms'] : ['120ms', '160ms'],
                transitionTimingFunction: [EASE_OUT, isButtonShown ? SPRING : EASE_OUT],
              },
            ]}>
            <IconButton variant="primary" {...action} />
          </Animated.View>
        </Pressable>
      </Glass>
      <Reveal>
        {excess > 0 ? (
          <Text
            accessibilityLiveRegion="polite"
            variant="note"
            tone="destructive"
            className="pt-2 text-center tabular-nums">
            Too long to send. Shorten it by {excess.toLocaleString()} characters.
          </Text>
        ) : null}
      </Reveal>
    </View>
  );
});
