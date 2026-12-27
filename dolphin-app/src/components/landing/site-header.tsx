import { useEffect, useRef } from 'react';

import { HomeLink } from '@/components/home-link';
import { ButtonLink } from '@/components/landing/button-link';
import { useStart } from '@/components/landing/use-start';
import { Icon } from '@/components/ui/icon';

export const SECTIONS = [
  { href: '#work', label: 'Finished work' },
  { href: '#how', label: 'How it works' },
  { href: '#words', label: 'Languages' },
  { href: '#with', label: 'What it can use' },
  { href: '#questions', label: 'Questions' },
];

export function SiteHeader() {
  const { isSignedIn, href, label } = useStart();
  const menuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function closeMenu(event: KeyboardEvent | PointerEvent) {
      const menu = menuRef.current;
      if (!menu?.open) return;
      const isOutside = event.type === 'pointerdown' && !menu.contains(event.target as Node);
      const isEscape = (event as KeyboardEvent).key === 'Escape';
      if (isOutside || isEscape) {
        menu.open = false;
      }
      if (isEscape) menu.querySelector('summary')?.focus();
    }

    document.addEventListener('pointerdown', closeMenu);
    document.addEventListener('keydown', closeMenu);
    return () => {
      document.removeEventListener('pointerdown', closeMenu);
      document.removeEventListener('keydown', closeMenu);
    };
  }, []);

  return (
    <header className="enter sticky top-5 z-20 mx-auto -mb-14 h-14 w-[calc(100%-2.5rem)] max-w-[69.5rem]">
      <div className="flex h-full items-center justify-between gap-4 rounded-2xl border border-border/60 bg-background/90 pl-4 pr-2.5 shadow-float backdrop-blur-xl">
        <HomeLink />
        <nav aria-label="Main" className="hidden gap-7 text-[14px] text-soft-foreground lg:flex">
          {SECTIONS.map((section) => (
            <a
              key={section.href}
              href={section.href}
              className="rounded-sm transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground">
              {section.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-1">
          {isSignedIn ? null : (
            <ButtonLink href="/login" variant="ghost" className="max-sm:hidden">
              Sign in
            </ButtonLink>
          )}
          <ButtonLink href={href}>{label}</ButtonLink>
          <details ref={menuRef} className="group lg:hidden">
            <summary
              aria-label="Menu"
              className="flex size-9 cursor-pointer list-none items-center justify-center rounded-full hover:bg-accent focus-visible:outline-2 focus-visible:outline-foreground">
              <Icon name="menu" className="text-foreground" />
            </summary>
            <nav
              aria-label="Menu"
              className="absolute inset-x-0 top-16 rounded-2xl border border-border bg-card p-2 shadow-float"
              onClick={() => {
                if (menuRef.current) menuRef.current.open = false;
              }}>
              {SECTIONS.map((section) => (
                <a
                  key={section.href}
                  href={section.href}
                  className="flex h-12 items-center rounded-xl px-3 text-[17px] active:bg-accent">
                  {section.label}
                </a>
              ))}
              {isSignedIn ? null : (
                <ButtonLink href="/login" variant="ghost" size="lg" className="w-full justify-start! px-3! sm:hidden">
                  Sign in
                </ButtonLink>
              )}
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
