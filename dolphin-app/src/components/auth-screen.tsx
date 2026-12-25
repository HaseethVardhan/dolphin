import { type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthArt } from '@/components/auth-art';
import { HomeLink } from '@/components/home-link';
import { Alert } from '@/components/ui/alert';
import { Appear } from '@/components/ui/motion';
import { Text } from '@/components/ui/text';
import type { Message } from '@/lib/message';

interface AuthScreenProps {
  title: string;
  detail: ReactNode;
  error?: Message | null;
  notice?: Message | null;
  children?: ReactNode;
}

/** One task on the left. On a wide web page, a painting stands beside it. */
export function AuthScreen({ title, detail, error, notice, children }: AuthScreenProps) {
  const insets = useSafeAreaInsets();

  return (
    <View className="flex-1 flex-row bg-background">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1">
        <ScrollView
          contentContainerClassName="grow"
          contentContainerStyle={{
            paddingTop: insets.top,
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingBottom: insets.bottom,
          }}
          keyboardShouldPersistTaps="handled">
          <View role="banner" className="h-16 flex-row items-center px-5 lg:px-8">
            <HomeLink />
          </View>
          <View role="main" className="grow px-5 pb-12 pt-10 md:justify-center md:pb-24 md:pt-4">
            <View className="w-full max-w-[360px] self-center">
              <Appear key={title}>
                <Text accessibilityRole="header" variant="display">
                  {title}
                </Text>
                <View className="mt-2.5 flex-row flex-wrap items-center gap-x-1.5">
                  {typeof detail === 'string' ? <Text tone="soft">{detail}</Text> : detail}
                </View>
              </Appear>
              <Appear delay={70} className="mt-8 gap-5">
                {error ? <Alert key={error.title} tone="destructive" message={error} /> : null}
                {notice ? <Alert key={notice.title} tone="success" message={notice} /> : null}
                {children}
              </Appear>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <AuthArt />
    </View>
  );
}
