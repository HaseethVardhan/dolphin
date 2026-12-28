import type { Metadata } from 'expo-router/server';

import { Bullets, DocumentPage, Paragraph, Rows, Section } from '@/components/pages/document-page';
import { InlineLink } from '@/components/ui/inline-link';
import { CONTACT_EMAIL } from '@/lib/contact';
import { SITE_URL } from '@/lib/site';

export function generateMetadata(): Metadata {
  return {
    title: 'Privacy · Dolphin',
    description: 'What Dolphin keeps, who else sees it, for how long, and how to delete it.',
    ...(SITE_URL && { alternates: { canonical: `${SITE_URL}/privacy` } }),
  };
}

/** Says what the code does. When something new is kept or sent somewhere, it has to stand here first. */
export default function PrivacyScreen() {
  return (
    <DocumentPage
      title="Privacy"
      intro="Dolphin works with what is private: your messages, files, mail and plans. Here is what we keep, who else sees it, and how to delete it. Last changed on 28 December 2026.">
      <Section title="What we keep">
        <Bullets
          items={[
            'Your account: your email address. When you sign in with Google, also your name and picture.',
            'Your chat: what you write, what Dolphin answers, and what it looked up for that. When it read a mail or a file of yours for an answer, that stays with the answer.',
            'Photos and files that you send. Photos are made smaller on your device first, and the place where they were taken is removed.',
            'Voice calls: what was said, in words, and how long it was. Never the sound.',
            'Messages that you speak: the words, once you send them. Never the sound.',
            'What Dolphin remembers: facts, rules, events and reminders. You find them under Memory and Tasks.',
            'Connected apps: which ones, the address of the account, what you always approve, and a list of what Dolphin did there. The keys to them are not with us, but with Composio.',
            'How many files you send in a day, and how much longer work you start. Only the numbers.',
            'The devices that you want to be notified on, your time zone, and whether you have the app open right now.',
            'Answers that you report, with the reason.',
          ]}
        />
        <Paragraph>
          Your browser or phone keeps your sign-in and your choices, such as the voice and the look. There are no ads and
          no trackers, and we do not sell anything about you.
        </Paragraph>
      </Section>

      <Section title="Who else gets something">
        <Paragraph>
          Dolphin is made of several services. Each gets only what it needs for its part. What it does with that beyond
          its part, and for how long it keeps it, stands in its own policy.
        </Paragraph>
        <Rows
          rows={[
            {
              name: 'Sarvam AI',
              text: (
                <>
                  What you write and say, your photos and scanned pages, and what Dolphin remembers or has read for you,
                  as far as an answer needs it. Its models answer, listen, speak and read. It keeps scanned pages for up
                  to 45 days. <InlineLink href="https://sarvam.ai/privacy-policy">Its policy</InlineLink>
                </>
              ),
            },
            {
              name: 'Exa',
              text: (
                <>
                  The words of a web search and the addresses of the pages to read, with a code in place of who you are.{' '}
                  <InlineLink href="https://exa.ai/privacy-policy">Its policy</InlineLink>
                </>
              ),
            },
            {
              name: 'Composio',
              text: (
                <>
                  The keys to the apps that you connect, what Dolphin asks of them, and what comes back, mails included.
                  It keeps a log of that for up to a year.{' '}
                  <InlineLink href="https://composio.dev/privacy">Its policy</InlineLink>
                </>
              ),
            },
            {
              name: 'Pinecone',
              text: 'What Dolphin remembers, turned into numbers, so that it can find it again. Not the words.',
            },
            { name: 'Cloudflare', text: 'Keeps the photos and files that you send.' },
            { name: 'Supabase', text: 'Your sign-in, and the database with everything else that we keep.' },
            { name: 'Amazon', text: 'Runs our server, in Mumbai.' },
            { name: 'Vercel', text: 'Delivers this website.' },
            {
              name: 'Notifications',
              text: 'Expo passes them on to Apple or Google for phones, with the words in them. For browsers they go through Google, Apple, Mozilla or Microsoft, who cannot read them.',
            },
            {
              name: 'Your own apps',
              text: 'What you approve goes there, and to the people in it, such as whoever gets your mail.',
            },
          ]}
        />
      </Section>

      <Section title="What Dolphin reads at Google">
        <Paragraph>
          Dolphin reads your Gmail, Calendar, Drive, Docs and Sheets only when you connect them, and only to do what you
          ask for. We do not use it for ads and do not sell it. Nobody at Dolphin reads it, unless you ask us to look at a
          problem, the law demands it, or it is needed to stop misuse.
        </Paragraph>
        <Paragraph>
          Dolphin’s use and transfer of information received from Google APIs to any other app will adhere to the{' '}
          <InlineLink href="https://developers.google.com/terms/api-services-user-data-policy">
            Google API Services User Data Policy
          </InlineLink>
          , including the Limited Use requirements.
        </Paragraph>
      </Section>

      <Section title="How long it stays">
        <Bullets
          items={[
            'Your chat, files and what Dolphin remembers: until you delete them.',
            'A file that you picked and did not send: one day.',
            'How many files you sent in a day, and how much longer work you started: 35 days. When you delete everything, the numbers of that day stay so long, or its limits would begin again.',
            'After you delete your data or your account, nothing of it can be read any more. The services above are told to delete it too, and it can take them a while. What stands in the logs of Composio and Sarvam AI goes when its time is over.',
          ]}
        />
      </Section>

      <Section title="What you can do">
        <Bullets
          items={[
            'Read and delete what Dolphin remembers, under Memory.',
            'Disconnect an app, under Connections. The key to it is deleted at Composio.',
            'Have Dolphin ask you each time, by turning off what you always approve.',
            'Turn off notifications, or what they are about, in Settings.',
            <>
              Delete all your data or your account, in Settings.{' '}
              <InlineLink href="/delete-account">How that works</InlineLink>
            </>,
            'Take back your agreement to this page at any time, by deleting your account.',
          ]}
        />
      </Section>

      <Section title="Children">
        <Paragraph>Dolphin is made for adults. Please do not use it when you are under 18.</Paragraph>
      </Section>

      <Section title="When this changes">
        <Paragraph>
          When we begin to keep something new, or a new service gets something, it stands here first. For anything that
          matters we ask you again in the app.
        </Paragraph>
      </Section>

      {CONTACT_EMAIL ? (
        <Section title="Questions and complaints">
          <Paragraph>
            Write to <InlineLink href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</InlineLink>, also when you want to know
            what we have about you, or have something put right.
          </Paragraph>
        </Section>
      ) : null}
    </DocumentPage>
  );
}
