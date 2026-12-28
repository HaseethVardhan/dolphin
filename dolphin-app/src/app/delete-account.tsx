import { useRouter } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { View } from 'react-native';

import { Bullets, DocumentPage, Paragraph, Section } from '@/components/pages/document-page';
import { Button } from '@/components/ui/button';
import { InlineLink } from '@/components/ui/inline-link';
import { CONTACT_EMAIL } from '@/lib/contact';
import { SITE_URL } from '@/lib/site';
import { useAuth } from '@/providers/auth-provider';

export function generateMetadata(): Metadata {
  return {
    title: 'Delete your account · Dolphin',
    description: 'How to delete your Dolphin account and everything in it.',
    ...(SITE_URL && { alternates: { canonical: `${SITE_URL}/delete-account` } }),
  };
}

/** The app stores ask for an address where this can be read without the app. */
export default function DeleteAccountScreen() {
  const router = useRouter();
  const isSignedIn = useAuth().session !== null;

  return (
    <DocumentPage
      title="Delete your account"
      intro="You do it yourself, in Dolphin, and it begins at once. Nothing brings it back.">
      <Section title="How">
        <Bullets
          isNumbered
          items={[
            'Sign in to Dolphin, here or in the app.',
            'Open Settings, and go to the end.',
            'Press “Delete” beside “Delete my account”, and once more to be sure.',
          ]}
        />
        <View className="flex-row pt-2">
          <Button
            title={isSignedIn ? 'Open Settings' : 'Sign in'}
            variant="primary"
            onPress={() => router.navigate(isSignedIn ? '/settings' : '/login')}
          />
        </View>
      </Section>

      <Section title="What is deleted">
        <Bullets
          items={[
            'Your chat, with everything that was said on calls',
            'Your photos and files',
            'What Dolphin remembers, and your reminders',
            'The keys to your connected apps, and the list of what Dolphin did there',
            'Your sign-in',
          ]}
        />
        <Paragraph>
          What Dolphin has made in your own apps, such as a document or a mail that was sent, stays there.
        </Paragraph>
      </Section>

      <Section title="What stays for a while">
        <Paragraph>
          How many files you sent on that day, and how much longer work you started, for 35 days: only numbers. What
          Composio and Sarvam AI have in their logs goes when its time is over. The <InlineLink href="/privacy">privacy page</InlineLink> says more.
        </Paragraph>
      </Section>

      <Section title="Only your data">
        <Paragraph>
          In the same place you can delete all your data and keep your sign-in, to begin again.
        </Paragraph>
      </Section>

      {CONTACT_EMAIL ? (
        <Section title="When you cannot sign in">
          <Paragraph>
            Write to <InlineLink href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</InlineLink> from the address of your
            account, and we do it for you.
          </Paragraph>
        </Section>
      ) : null}
    </DocumentPage>
  );
}
