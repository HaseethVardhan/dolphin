import '@/global.css';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import * as SystemUI from 'expo-system-ui';
import { type ReactNode, useEffect } from 'react';
import { Platform, View } from 'react-native';
import { useCSSVariable, useUniwind } from 'uniwind';

import { KeyboardProvider } from '@/components/keyboard/keyboard';
import { TravelDot } from '@/components/ui/motion';
import { useAppFonts } from '@/lib/fonts';
import { applyTheme } from '@/lib/preferences';
import { AuthProvider, useAuth } from '@/providers/auth-provider';

applyTheme();

export { ErrorScreen as ErrorBoundary } from '@/components/error-screen';

const COLOR_VARIABLES = [
  '--color-background',
  '--color-card',
  '--color-foreground',
  '--color-border',
  '--color-primary',
  '--color-destructive',
];

function AuthGate() {
  const { session, isLoading, needsNewPassword } = useAuth();
  const isSignedIn = session !== null;
  const isLandingPage = usePathname() === '/' && Platform.OS === 'web';

  // The landing page is for everyone, so it never waits for the session.
  if (isLoading && !isLandingPage) {
    return (
      <View
        accessibilityLabel="Loading"
        className="flex-1 items-center justify-center bg-background">
        <TravelDot />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
      <Stack.Screen name="index" />
      <Stack.Protected
        guard={isSignedIn && !needsNewPassword}
        redirectTo={isSignedIn ? 'reset-password' : 'login'}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={isSignedIn && needsNewPassword} redirectTo="(app)">
        <Stack.Screen name="reset-password" />
      </Stack.Protected>
      <Stack.Protected guard={!isSignedIn} redirectTo="(app)">
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Screen name="auth/callback" />
    </Stack>
  );
}

function NavigationTheme({ children }: { children: ReactNode }) {
  const { theme } = useUniwind();
  const values = useCSSVariable(COLOR_VARIABLES).map(String);
  // The web page follows the variables itself, also before any script runs.
  const [background, card, text, border, primary, notification] =
    Platform.OS === 'web' ? COLOR_VARIABLES.map((name) => `var(${name})`) : values;

  useEffect(() => {
    if (Platform.OS !== 'web') {
      SystemUI.setBackgroundColorAsync(background);
    }
  }, [background]);

  return (
    <ThemeProvider
      value={{
        ...(theme === 'dark' ? DarkTheme : DefaultTheme),
        colors: { background, card, text, border, primary, notification },
      }}>
      {children}
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const areFontsReady = useAppFonts();

  if (!areFontsReady) {
    return null;
  }

  return (
    <NavigationTheme>
      <KeyboardProvider>
        <AuthProvider>
          <AuthGate />
        </AuthProvider>
      </KeyboardProvider>
    </NavigationTheme>
  );
}
