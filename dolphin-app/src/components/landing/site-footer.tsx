import { PageLink } from '@/components/landing/page-link';
import { PAINTINGS } from '@/components/landing/painting';
import { SECTIONS } from '@/components/landing/site-header';
import { useStart } from '@/components/landing/use-start';
import { Logo } from '@/components/ui/logo';
import { CONTACT_EMAIL } from '@/lib/contact';

const LINK =
  'rounded-sm transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground';

const PAGES = [
  { href: '/privacy', label: 'Privacy' },
  { href: '/terms', label: 'Terms' },
  { href: '/delete-account', label: 'Delete your account' },
] as const;

export function SiteFooter() {
  const { isSignedIn, href, label } = useStart();

  return (
    <footer className="mx-auto w-full max-w-6xl px-5 pb-8 pt-10 text-[14px]/[22px] text-soft-foreground">
      <div className="flex flex-col gap-8 pb-10 lg:flex-row lg:items-center lg:justify-between">
        <Logo />
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-7 gap-y-3">
            {SECTIONS.map((section) => (
              <li key={section.href}>
                <a className={LINK} href={section.href}>
                  {section.label}
                </a>
              </li>
            ))}
            {isSignedIn ? null : (
              <li>
                <PageLink href="/login" className={LINK}>
                  Sign in
                </PageLink>
              </li>
            )}
            <li>
              <PageLink href={href} className={LINK}>
                {label}
              </PageLink>
            </li>
          </ul>
        </nav>
      </div>
      <div className="flex flex-col gap-3 border-t border-border pt-6 text-[13px] sm:flex-row sm:justify-between">
        <ul className="flex flex-wrap gap-x-5 gap-y-2">
          {/* Without a year: the page is written when it is deployed, and drawn all over when it says another one then. */}
          <li>© Dolphin</li>
          {PAGES.map(({ href, label }) => (
            <li key={label}>
              <PageLink href={href} className={LINK}>
                {label}
              </PageLink>
            </li>
          ))}
          {CONTACT_EMAIL ? (
            <li>
              <a href={`mailto:${CONTACT_EMAIL}`} className={LINK}>
                Write to us
              </a>
            </li>
          ) : null}
        </ul>
        <p>
          The painting at sign in is{' '}
          <a className={`${LINK} underline underline-offset-4`} href={PAINTINGS.pourville.href} rel="noreferrer" target="_blank">
            {PAINTINGS.pourville.credit}
            <span className="sr-only">, opens in a new tab</span>
          </a>
          , in the public domain.
        </p>
      </div>
    </footer>
  );
}
