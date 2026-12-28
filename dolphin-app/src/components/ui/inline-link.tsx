import { type Href, Link } from 'expo-router';
import { withUniwind } from 'uniwind';

import { cn, FOCUS_RING } from '@/components/ui/styles';

const StyledLink = withUniwind(Link);

/** A link inside of a sentence, in the size and colour of its words. Another website opens beside this one. */
export function InlineLink({ href, children }: { href: Href; children: string }) {
  const isOutside = typeof href === 'string' && href.startsWith('https:');

  return (
    <StyledLink
      href={href}
      target={isOutside ? '_blank' : undefined}
      className={cn(
        'rounded-sm underline decoration-control web:underline-offset-4 web:transition-colors web:duration-150 web:hover:decoration-foreground',
        FOCUS_RING,
      )}>
      {children}
    </StyledLink>
  );
}
