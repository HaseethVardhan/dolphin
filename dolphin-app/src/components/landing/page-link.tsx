import { type Href, Link } from 'expo-router';
import type { ComponentProps } from 'react';

interface AnchorProps extends ComponentProps<'a'> {
  onPress?: unknown;
}

/** The router also passes `onPress`, which only native elements know. */
function Anchor({ onPress: _onPress, ...props }: AnchorProps) {
  return <a {...props} />;
}

interface PageLinkProps extends Omit<ComponentProps<'a'>, 'href'> {
  href: Href;
}

/** A plain web link that moves between pages without loading the site again. */
export function PageLink({ href, ...props }: PageLinkProps) {
  return (
    <Link href={href} asChild>
      <Anchor {...props} />
    </Link>
  );
}
