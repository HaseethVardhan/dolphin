import type { Metadata } from 'expo-router/server';

import { Bullets, DocumentPage, Paragraph, Section } from '@/components/pages/document-page';
import { InlineLink } from '@/components/ui/inline-link';
import { CONTACT_EMAIL } from '@/lib/contact';
import { SITE_URL } from '@/lib/site';

export function generateMetadata(): Metadata {
  return {
    title: 'Terms · Dolphin',
    description: 'What you can expect from Dolphin, and what we ask of you.',
    ...(SITE_URL && { alternates: { canonical: `${SITE_URL}/terms` } }),
  };
}

export default function TermsScreen() {
  return (
    <DocumentPage
      title="Terms"
      intro="What you can expect from Dolphin, and what we ask of you. By using it you agree to this. Last changed on 27 December 2026.">
      <Section title="What Dolphin is">
        <Paragraph>
          Dolphin is an AI that does tasks for you: it looks things up, writes, remembers, reminds you, and works in the
          apps that you connect.
        </Paragraph>
      </Section>

      <Section title="It can be wrong">
        <Paragraph>
          Dolphin makes mistakes, also when it sounds sure. Check what matters before you rely on it, above all when it is
          about health, money or the law. It is no doctor, adviser or lawyer, and no help in an emergency.
        </Paragraph>
      </Section>

      <Section title="What it does in your apps">
        <Paragraph>
          Before Dolphin sends or changes something in an app of yours, it shows you what. What you approve, or have
          chosen to always approve, it does in your name, as if you had done it yourself.
        </Paragraph>
      </Section>

      <Section title="Your account">
        <Paragraph>
          You have to be 18. The account is for you alone, so keep your password to yourself. Connect only apps and send
          only files that you may use.
        </Paragraph>
      </Section>

      <Section title="What is not allowed">
        <Bullets
          items={[
            'Anything that is against the law, or harms or deceives someone.',
            'Mails or posts to people who do not want them.',
            'Getting into accounts or data of others.',
            'Disturbing the service, or getting around its limits.',
            'Selling Dolphin on as your own.',
          ]}
        />
      </Section>

      <Section title="Limits and breaks">
        <Paragraph>
          There is a limit for files and for longer work in a day, and for how much is kept. You find yours in Settings. We
          can change them, and Dolphin can be away for a while when something breaks or is repaired.
        </Paragraph>
      </Section>

      <Section title="What is yours stays yours">
        <Paragraph>
          What you send belongs to you, and what Dolphin makes for you is yours to use. We only work with it to do what you
          ask, as the <InlineLink href="/privacy">privacy page</InlineLink> says.
        </Paragraph>
      </Section>

      <Section title="How it ends">
        <Paragraph>
          You can stop at any time and <InlineLink href="/delete-account">delete your account</InlineLink>. We can block an
          account that breaks these rules. If we ever close Dolphin, we say so early enough to save what is yours.
        </Paragraph>
      </Section>

      <Section title="What we answer for">
        <Paragraph>
          We take care, but we offer Dolphin as it is and cannot promise that it always works or is always right. As far as
          the law allows, we do not answer for harm that comes from using it. Rights that the law gives you stay as they
          are. The law of India applies.
        </Paragraph>
      </Section>

      <Section title="When this changes">
        <Paragraph>We tell you in the app before new terms apply. If you do not want them, you can delete your account.</Paragraph>
      </Section>

      {CONTACT_EMAIL ? (
        <Section title="Contact">
          <Paragraph>
            Write to <InlineLink href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</InlineLink>.
          </Paragraph>
        </Section>
      ) : null}
    </DocumentPage>
  );
}
