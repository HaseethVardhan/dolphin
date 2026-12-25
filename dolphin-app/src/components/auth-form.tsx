import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

interface AuthScreenProps {
  subtitle: string;
  error?: string | null;
  notice?: string | null;
  children?: ReactNode;
}

export function AuthScreen({ subtitle, error, notice, children }: AuthScreenProps) {
  return (
    <ThemedView style={styles.flex}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <ThemedText type="subtitle" style={styles.centered}>
              Dolphin
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.subtitle}>
              {subtitle}
            </ThemedText>

            {error ? (
              <View accessibilityRole="alert" style={[styles.messageBox, styles.errorBox]}>
                <ThemedText type="small" style={styles.errorText}>
                  {error}
                </ThemedText>
              </View>
            ) : null}

            {notice ? (
              <View accessibilityRole="alert" style={[styles.messageBox, styles.noticeBox]}>
                <ThemedText type="small" style={styles.noticeText}>
                  {notice}
                </ThemedText>
              </View>
            ) : null}

            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

export function AuthField(props: TextInputProps) {
  const theme = useTheme();

  return (
    <TextInput
      accessibilityLabel={props.placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      placeholderTextColor={theme.textSecondary}
      style={[
        styles.input,
        {
          color: theme.text,
          backgroundColor: theme.backgroundElement,
          borderColor: theme.backgroundSelected,
        },
      ]}
      {...props}
    />
  );
}

interface AuthButtonProps {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: 'primary' | 'secondary';
}

export function AuthButton({
  title,
  onPress,
  disabled = false,
  busy = false,
  variant = 'primary',
}: AuthButtonProps) {
  const theme = useTheme();
  const isPrimary = variant === 'primary';
  const isInactive = disabled || busy;

  return (
    <Pressable
      accessibilityLabel={title}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: isInactive }}
      disabled={isInactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        isPrimary
          ? styles.primaryButton
          : { backgroundColor: theme.backgroundElement, borderColor: theme.backgroundSelected },
        (pressed || isInactive) && styles.inactive,
      ]}>
      {busy ? (
        <ActivityIndicator color={isPrimary ? '#ffffff' : theme.text} size="small" />
      ) : (
        <ThemedText type="smallBold" style={isPrimary && styles.primaryButtonText}>
          {title}
        </ThemedText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    gap: Spacing.three,
  },
  centered: {
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    marginBottom: Spacing.two,
  },
  messageBox: {
    padding: Spacing.three,
    borderRadius: 10,
    borderWidth: 1,
  },
  errorBox: {
    backgroundColor: '#FEECEC',
    borderColor: '#F09494',
  },
  errorText: {
    color: '#8C1D18',
  },
  noticeBox: {
    backgroundColor: '#EAF5EE',
    borderColor: '#7CC49A',
  },
  noticeText: {
    color: '#175933',
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  button: {
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButton: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  primaryButtonText: {
    color: '#ffffff',
  },
  inactive: {
    opacity: 0.6,
  },
});
