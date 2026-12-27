import { useRouter } from 'expo-router';
import { type ReactNode, useSyncExternalStore } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HomeLink } from '@/components/home-link';
import { PageTitle } from '@/components/page-title';
import { Button } from '@/components/ui/button';
import { InlineLink } from '@/components/ui/inline-link';
import { Text } from '@/components/ui/text';
import { CONTACT_EMAIL } from '@/lib/contact';

const COLUMN = 'w-full max-w-[640px] self-center px-5';
const neverChanges = () => () => {};

interface DocumentPageProps {
  title: string;
  intro: string;
  children: ReactNode;
}

/** A page to read, for everyone: in the apps, and on the website without an account. */
export function DocumentPage({ title, intro, children }: DocumentPageProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  // An app on the Home Screen has no button of its own to go back. The page is rendered to HTML first, where nobody came from.
  const canGoBack = useSyncExternalStore(neverChanges, router.canGoBack, () => false);

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <PageTitle>{`${title} · Dolphin`}</PageTitle>
      <View role="banner" className={`${COLUMN} h-16 flex-row items-center justify-between`}>
        <HomeLink />
        {canGoBack ? <Button title="Back" variant="ghost" onPress={router.back} /> : null}
      </View>
      <View role="main" className={`${COLUMN} gap-10 pb-16 pt-10 md:pt-16`}>
        <View className="gap-3">
          <Text level={1} variant="display">
            {title}
          </Text>
          <Text tone="soft">{intro}</Text>
        </View>
        {children}
      </View>
      <View role="contentinfo" className={`${COLUMN} pb-10`}>
        <View className="flex-row flex-wrap gap-x-6 gap-y-2 border-t border-border pt-5">
          <Text variant="small" tone="soft">
            <InlineLink href="/privacy">Privacy</InlineLink>
          </Text>
          <Text variant="small" tone="soft">
            <InlineLink href="/terms">Terms</InlineLink>
          </Text>
          <Text variant="small" tone="soft">
            <InlineLink href="/delete-account">Delete your account</InlineLink>
          </Text>
          {CONTACT_EMAIL ? (
            <Text variant="small" tone="soft">
              <InlineLink href={`mailto:${CONTACT_EMAIL}`}>Write to us</InlineLink>
            </Text>
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <Text level={2} variant="heading">
        {title}
      </Text>
      {children}
    </View>
  );
}

export function Paragraph({ children }: { children: ReactNode }) {
  return <Text tone="soft">{children}</Text>;
}

export function Bullets({ items, isNumbered = false }: { items: ReactNode[]; isNumbered?: boolean }) {
  return (
    <View role="list" className="gap-2">
      {items.map((item, index) => (
        <View key={index} role="listitem" className="flex-row">
          {isNumbered ? (
            <Text tone="soft" className="w-6 tabular-nums">
              {`${index + 1}.`}
            </Text>
          ) : (
            <View aria-hidden className="me-3 ms-1 mt-[10px] size-[5px] rounded-full bg-control" />
          )}
          <Text tone="soft" className="flex-1">
            {item}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A name on the left and what there is to say about it, under each other on a phone. */
export function Rows({ rows }: { rows: { name: string; text: ReactNode }[] }) {
  return (
    <View role="list" className="border-b border-border">
      {rows.map(({ name, text }) => (
        <View key={name} role="listitem" className="gap-1 border-t border-border py-4 md:flex-row md:gap-6">
          <Text variant="title" className="md:w-[168px]">
            {name}
          </Text>
          <Text tone="soft" className="md:flex-1">
            {text}
          </Text>
        </View>
      ))}
    </View>
  );
}
