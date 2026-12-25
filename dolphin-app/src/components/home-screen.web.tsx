import '@/components/landing/landing.css';

import { useEffect, useRef } from 'react';

import { AsksFirst } from '@/components/landing/asks-first';
import { Hero } from '@/components/landing/hero';
import { Questions } from '@/components/landing/questions';
import { SiteFooter } from '@/components/landing/site-footer';
import { SiteHeader } from '@/components/landing/site-header';
import { Steps } from '@/components/landing/steps';
import { WhatIsNext } from '@/components/landing/what-is-next';
import { YourWords } from '@/components/landing/your-words';
import { PageTitle } from '@/components/page-title';
import { SITE_TITLE } from '@/lib/site';

/** The landing page. */
export function HomeScreen() {
  const pageRef = useRef<HTMLDivElement>(null);

  // The page scrolls inside this element, so it needs focus for Space and the arrow keys to work.
  useEffect(() => {
    if (document.activeElement === document.body) {
      pageRef.current?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <div
      ref={pageRef}
      tabIndex={-1}
      className="landing h-dvh overflow-y-auto overflow-x-clip bg-background font-sans text-[16px]/[25px] text-foreground antialiased outline-none">
      <PageTitle>{SITE_TITLE}</PageTitle>
      <SiteHeader />
      <main>
        <Hero />
        <YourWords />
        <Steps />
        <WhatIsNext />
        <AsksFirst />
        <Questions />
      </main>
      <SiteFooter />
    </div>
  );
}
