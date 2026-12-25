import { PageLink } from '@/components/landing/page-link';
import { Logo } from '@/components/ui/logo';

export function HomeLink() {
  return (
    <PageLink
      href="/"
      aria-label="Dolphin, home"
      className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground">
      <Logo />
    </PageLink>
  );
}
