import { type ReactNode, type Ref, useId, useState } from 'react';
import {
  Pressable,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  View,
} from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Reveal, Swap } from '@/components/ui/motion';
import {
  cn,
  CONTROL,
  CONTROL_IDLE,
  CONTROL_INVALID,
  FOCUS_RING,
  HOVER,
} from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

interface FieldProps extends Omit<TextInputProps, 'accessibilityLabel' | 'className'> {
  label: string;
  hint?: string;
  error?: string;
  labelAction?: ReactNode;
  ref?: Ref<TextInputInstance>;
}

export function Field({
  label,
  hint,
  error,
  labelAction,
  secureTextEntry = false,
  ...props
}: FieldProps) {
  const messageId = useId();
  const [isRevealed, setIsRevealed] = useState(false);
  const message = error ?? hint;
  const revealIcon = isRevealed ? 'eyeOff' : 'eye';
  const webDescription = {
    'aria-describedby': message ? messageId : undefined,
    'aria-invalid': error ? true : undefined,
  };

  return (
    <View>
      <Text variant="label" className="mb-1.5">
        {label}
      </Text>
      <View>
        <TextInput
          accessibilityHint={message}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColorClassName="accent-muted-foreground"
          secureTextEntry={secureTextEntry && !isRevealed}
          className={cn(
            'h-11 rounded-control pl-3 text-[16px]',
            secureTextEntry ? 'pr-11' : 'pr-3',
            CONTROL,
            error ? CONTROL_INVALID : CONTROL_IDLE,
          )}
          {...webDescription}
          {...props}
        />
        {secureTextEntry ? (
          <Pressable
            accessibilityLabel={isRevealed ? 'Hide password' : 'Show password'}
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => setIsRevealed(!isRevealed)}
            className={cn(
              'touch-area absolute right-1.5 top-1.5 size-8 items-center justify-center rounded-md',
              'active:bg-accent web:hover:bg-accent',
              FOCUS_RING,
              HOVER,
            )}>
            <Swap id={revealIcon}>
              <Icon name={revealIcon} className="text-muted-foreground" />
            </Swap>
          </Pressable>
        ) : null}
      </View>
      <Reveal>
        {message ? (
          <View className="flex-row gap-1.5 pt-1.5">
            {error ? (
              <View className="pt-0.5">
                <Icon name="alert" className="text-destructive" />
              </View>
            ) : null}
            <Text
              accessibilityLiveRegion={error ? 'polite' : 'none'}
              nativeID={messageId}
              variant="note"
              tone={error ? 'destructive' : 'soft'}
              className="flex-1">
              {message}
            </Text>
          </View>
        ) : null}
      </Reveal>
      {labelAction ? <View className="absolute right-0 top-0">{labelAction}</View> : null}
    </View>
  );
}
