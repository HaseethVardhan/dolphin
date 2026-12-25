import type { LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

interface IconButtonProps {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  isFilled?: boolean;
  isSolid?: boolean;
  disabled?: boolean;
}

export function IconButton({
  icon: Icon,
  label,
  onPress,
  isFilled = false,
  isSolid = false,
  disabled = false,
}: IconButtonProps) {
  const theme = useTheme();
  const iconColor = isFilled && !disabled ? theme.onAccent : theme.textSecondary;

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed, hovered }) => [
        styles.iconButton,
        hovered && { backgroundColor: theme.backgroundElement },
        isFilled && { backgroundColor: theme.accent },
        disabled && { backgroundColor: theme.backgroundSelected },
        pressed && styles.pressed,
      ]}>
      <Icon
        color={iconColor}
        fill={isSolid ? iconColor : 'none'}
        size={isSolid ? 14 : 18}
        strokeWidth={2}
      />
    </Pressable>
  );
}

interface PillButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
}

export function PillButton({ title, onPress, variant = 'secondary' }: PillButtonProps) {
  const theme = useTheme();
  const isPrimary = variant === 'primary';

  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={4}
      onPress={onPress}
      style={({ pressed, hovered }) => [
        styles.pill,
        { borderColor: variant === 'secondary' ? theme.line : 'transparent' },
        hovered && { backgroundColor: theme.backgroundElement },
        isPrimary && { backgroundColor: theme.accent },
        pressed && styles.pressed,
      ]}>
      <ThemedText type="small" themeColor={isPrimary ? 'onAccent' : 'text'}>
        {title}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    minHeight: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.85,
  },
});
