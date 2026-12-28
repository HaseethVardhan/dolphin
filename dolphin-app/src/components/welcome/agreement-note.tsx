import { InlineLink } from '@/components/ui/inline-link';
import { Text } from '@/components/ui/text';

/** Who reads along, and what going on means. It stands beside each button that means it. */
export function AgreementNote({ className }: { className?: string }) {
  return (
    <Text variant="note" tone="soft" className={className}>
      What you write, say and send goes to Sarvam AI, which answers you. The{' '}
      <InlineLink href="/privacy">privacy page</InlineLink> says who else helps. By going on you agree to it, and to the{' '}
      <InlineLink href="/terms">terms</InlineLink>.
    </Text>
  );
}
