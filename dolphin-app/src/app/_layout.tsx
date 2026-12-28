import '@/global.css';

import {
  DarkTheme,
  DefaultTheme,
  type Href,
  Stack,
  ThemeProvider,
  usePathname,
  useRouter,
} from 'expo-router';
import * as SystemUI from 'expo-system-ui';
import { type ReactNode, useEffect, useEffectEvent } from 'react';
import { Platform, View } from 'react-native';
import { useCSSVariable, useUniwind } from 'uniwind';

import { KeyboardProvider } from '@/components/keyboard/keyboard';
import { UpdatePrompt } from '@/components/update-prompt';
import { Waiting } from '@/components/ui/waiting';
import { useAppFonts } from '@/lib/fonts';
import { applyTheme } from '@/lib/preferences';
import { isPublicPage } from '@/lib/public-pages';
import { keepWantedScreen, takeWantedScreen } from '@/lib/wanted-screen';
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
  const isIn = isSignedIn && !needsNewPassword;
  const router = useRouter();
  const pathname = usePathname();
  const isPublic = isPublicPage(pathname);

  const lookWhoIsHere = useEffectEvent(() => {
    if (!isLoading && !isSignedIn) keepWantedScreen();
  });
  useEffect(() => lookWhoIsHere(), [isLoading]);

  const goWhereTheyWanted = useEffectEvent(() => {
    // The page for links from mails and from Google does so itself.
    if (pathname.startsWith('/auth/')) return;
    const wanted = takeWantedScreen();
    if (wanted) router.replace(wanted as Href);
  });
  useEffect(() => {
    if (isIn) goWhereTheyWanted();
  }, [isIn]);

  // These are for everyone, so they never wait for the session.
  if (isLoading && !isPublic) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <Waiting label="Loading" />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
      <Stack.Screen name="index" />
      <Stack.Protected
        guard={isIn}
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
          <UpdatePrompt />
        </AuthProvider>
      </KeyboardProvider>
    </NavigationTheme>
  );
}
