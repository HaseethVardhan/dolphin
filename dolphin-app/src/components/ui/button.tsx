import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable } from 'react-native';

import { Icon } from '@/components/ui/icon';
import type { IconName } from '@/components/ui/icon-paths';
import { Press, Swap, TravelDot } from '@/components/ui/motion';
import { cn, FOCUS_RING, HOVER } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';

const VARIANTS = {
  primary: {
    surface: 'bg-primary web:hover:bg-primary-hover',
    tone: 'onPrimary',
    icon: 'text-primary-foreground',
    dot: 'bg-primary-foreground',
  },
  /** Takes something away for good. */
  destructive: {
    surface: 'bg-destructive web:hover:opacity-90',
    tone: 'onPrimary',
    icon: 'text-primary-foreground',
    dot: 'bg-primary-foreground',
  },
  secondary: {
    surface: 'border border-border-strong bg-card web:hover:border-control web:hover:bg-background',
    tone: 'default',
    icon: 'text-foreground',
    dot: 'bg-foreground',
  },
  ghost: {
    surface: 'web:hover:bg-accent',
    tone: 'soft',
    icon: 'text-soft-foreground',
    dot: 'bg-foreground',
  },
} as const;

const DISABLED = { surface: 'bg-muted', tone: 'muted', icon: 'text-muted-foreground' } as const;

const SIZES = {
  md: { surface: 'h-9 px-4', hitSlop: 4 },
  // As tall as a field, for the buttons of a form.
  field: { surface: 'h-11 px-5', hitSlop: 0 },
};

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  icon?: IconName;
  leading?: ReactNode;
  busyTitle?: string;
  /** The shortcut that does the same, see `shortcutLabel`. */
  keys?: string | null;
  disabled?: boolean;
  ref?: Ref<ComponentRef<typeof Pressable>>;
}

/** Shows our loading mark and stops responding while `busyTitle` is set. */
export function Button({
  title,
  onPress,
  variant = 'secondary',
  size = 'md',
  icon,
  leading,
  busyTitle,
  keys,
  disabled = false,
  ref,
}: ButtonProps) {
  const isBusy = busyTitle !== undefined;
  const look = disabled && !isBusy ? DISABLED : VARIANTS[variant];

  return (
    <Press
      ref={ref}
      accessibilityRole="button"
      accessibilityState={{ busy: isBusy, disabled: disabled || isBusy }}
      disabled={disabled || isBusy}
      hitSlop={SIZES[size].hitSlop}
      onPress={onPress}
      className={cn('rounded-full', FOCUS_RING)}
      surfaceClassName={cn(
        'flex-row items-center justify-center gap-2 rounded-full',
        SIZES[size].surface,
        look.surface,
        look === DISABLED && variant === 'secondary' && 'border border-border',
        HOVER,
      )}>
      {isBusy ? (
        <TravelDot className={VARIANTS[variant].dot} />
      ) : icon ? (
        <Icon name={icon} className={look.icon} />
      ) : (
        leading
      )}
      <Text variant="label" tone={look.tone} numberOfLines={1} className="shrink">
        {busyTitle ?? title}
      </Text>
      {keys && !isBusy ? (
        <Text aria-hidden variant="note" tone={look.tone} className="opacity-60">
          {keys}
        </Text>
      ) : null}
    </Press>
  );
}

const ICON_SIZES = {
  sm: { surface: 'size-8', hitSlop: 6 },
  md: { surface: 'size-9', hitSlop: 4 },
};

export interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost';
  size?: keyof typeof ICON_SIZES;
  disabled?: boolean;
  ref?: Ref<ComponentRef<typeof Pressable>>;
}

export function IconButton({
  icon,
  label,
  onPress,
  variant = 'ghost',
  size = 'md',
  disabled = false,
  ref,
}: IconButtonProps) {
  const look = disabled ? DISABLED : VARIANTS[variant];

  return (
    <Press
      ref={ref}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={ICON_SIZES[size].hitSlop}
      onPress={onPress}
      pressedScale={0.92}
      className={cn('rounded-full', FOCUS_RING)}
      surfaceClassName={cn(
        'items-center justify-center rounded-full',
        ICON_SIZES[size].surface,
        look.surface,
        HOVER,
      )}>
      <Swap id={icon}>
        <Icon name={icon} className={look.icon} />
      </Swap>
    </Press>
  );
}

interface TextLinkProps {
  title: string;
  /** Says more than the title to those who cannot see what it stands beside. */
  label?: string;
  onPress: () => void;
  disabled?: boolean;
}

export function TextLink({ title, label, onPress, disabled = false }: TextLinkProps) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={12}
      onPress={onPress}
      className={cn('touch-area rounded active:opacity-60 disabled:opacity-50', FOCUS_RING)}>
      <Text
        variant="label"
        className="underline decoration-control web:underline-offset-4 web:transition-colors web:duration-150 web:hover:decoration-foreground">
        {title}
      </Text>
    </Pressable>
  );
}
