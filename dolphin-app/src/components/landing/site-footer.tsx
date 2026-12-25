import { ButtonLink } from '@/components/landing/button-link';
import { PageLink } from '@/components/landing/page-link';
import { PAINTINGS } from '@/components/landing/painting';
import { SECTIONS } from '@/components/landing/site-header';
import { useStart } from '@/components/landing/use-start';
import { Icon } from '@/components/ui/icon';
import { Logo } from '@/components/ui/logo';

const LINK =
  'inline-flex items-center gap-1 rounded-sm text-soft-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground';

export function SiteFooter() {
  const { isSignedIn, href, label } = useStart();

  return (
    <footer className="mx-auto w-full max-w-6xl px-5 pb-8 pt-16 sm:pt-24">
      <div className="reveal relative flex flex-col items-start gap-8 pb-20 sm:pb-28 lg:flex-row lg:items-end lg:justify-between">
        <h2 className="text-[clamp(2.6rem,7.2vw,5.5rem)]/[1] font-medium tracking-[-0.05em]">
          <span className="block text-muted-foreground">Bolo,</span> kya karna hai?
        </h2>
        <svg
          aria-hidden="true"
          className="leap-on-view mb-8 hidden h-24 min-w-0 flex-1 text-control lg:block"
          fill="none"
          preserveAspectRatio="xMaxYMax meet"
          viewBox="0 0 420 96">
          <path
            d="M6 84C70 -8 300 -20 412 78"
            pathLength={1}
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="2"
          />
        </svg>
        <ButtonLink href={href} size="lg" hasArrow className="lg:mb-3">
          {label}
        </ButtonLink>
      </div>

      <div className="grid gap-x-8 gap-y-12 border-t border-border pt-12 text-[14px] sm:grid-cols-[minmax(0,5fr)_minmax(0,2fr)_minmax(0,2fr)_minmax(0,4fr)]">
        <div>
          <Logo />
          <p className="mt-4 max-w-60 text-soft-foreground">
            One assistant for everyday life and work.
          </p>
        </div>
        <nav aria-label="On this page">
          <h3 className="text-soft-foreground">This page</h3>
          <ul className="mt-3 flex flex-col gap-2.5">
            {SECTIONS.map((section) => (
              <li key={section.href}>
                <a className={LINK} href={section.href}>
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Dolphin">
          <h3 className="text-soft-foreground">Dolphin</h3>
          <ul className="mt-3 flex flex-col gap-2.5">
            <li>
              <PageLink href={href} className={LINK}>
                {label}
              </PageLink>
            </li>
            {isSignedIn ? null : (
              <li>
                <PageLink href="/login" className={LINK}>
                  Sign in
                </PageLink>
              </li>
            )}
          </ul>
        </nav>
        <div>
          <h3 className="text-soft-foreground">Paintings</h3>
          <ul className="mt-3 flex flex-col gap-2.5">
            {Object.values(PAINTINGS).map(({ credit, href: page }) => (
              <li key={page}>
                <a className={LINK} href={page} rel="noreferrer" target="_blank">
                  {credit}
                  <Icon name="arrowOut" size={14} className="shrink-0 text-muted-foreground" />
                  <span className="sr-only">, opens in a new tab</span>
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-soft-foreground">Cleveland Museum of Art, public domain.</p>
        </div>
      </div>
      <p className="mt-14 border-t border-border pt-6 text-[13px] text-soft-foreground">
        © {new Date().getFullYear()} Dolphin
      </p>
    </footer>
  );
}
