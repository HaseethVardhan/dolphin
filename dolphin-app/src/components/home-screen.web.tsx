import '@/components/landing/landing.css';

import { useEffect, useRef } from 'react';

import { FinishedWork } from '@/components/landing/finished-work';
import { Hero } from '@/components/landing/hero';
import { InCharge } from '@/components/landing/in-charge';
import { NightShore } from '@/components/landing/night-shore';
import { Overnight } from '@/components/landing/overnight';
import { Questions } from '@/components/landing/questions';
import { RealCall } from '@/components/landing/real-call';
import { SiteHeader } from '@/components/landing/site-header';
import { WhatItHas } from '@/components/landing/what-it-has';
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
      <link
        rel="preload"
        href="/fonts/newsreader-display.woff2"
        as="font"
        type="font/woff2"
        crossOrigin="anonymous"
      />
      <SiteHeader />
      <main>
        <Hero />
        <FinishedWork />
        <Overnight />
        <YourWords />
        <RealCall />
        <WhatItHas />
        <InCharge />
        <Questions />
      </main>
      <NightShore />
    </div>
  );
}
