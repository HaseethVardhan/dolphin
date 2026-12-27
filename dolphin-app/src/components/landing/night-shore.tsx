import { type CSSProperties, useRef } from 'react';
import { ScopedTheme } from 'uniwind';

import { SiteFooter } from '@/components/landing/site-footer';
import { TaskBox } from '@/components/landing/task-box';
import { TaskSea } from '@/components/landing/task-sea';

/** Rows of dots in which the day ends. */
const ROWS = 14;

/** The end of the page: the sea from its start, at night, and what is under it. */
export function NightShore() {
  const wordsRef = useRef<HTMLDivElement>(null);

  return (
    <>
      <div aria-hidden="true" className="night-edge">
        {Array.from({ length: ROWS }, (_, row) => (
          <span key={row} style={{ '--day': 1 - (row + 0.5) / ROWS } as CSSProperties} />
        ))}
      </div>
      <ScopedTheme theme="dark">
        <div className="night-shore bg-background text-foreground">
          <section className="hero relative isolate overflow-clip">
            <div className="mx-auto w-full max-w-6xl px-5 pb-72 pt-16 sm:pt-24">
              <div ref={wordsRef}>
                <h2 className="text-[clamp(2.25rem,11vw,2.75rem)]/[1.02] sm:text-[clamp(2.75rem,6.1vw,5.5rem)]/[1.02]">
                  <span className="block">What’s first</span>
                  <span className="block">on your list?</span>
                </h2>
                <TaskBox className="mt-9" />
              </div>
            </div>
            <TaskSea wordsRef={wordsRef} />
          </section>
          <SiteFooter />
        </div>
      </ScopedTheme>
    </>
  );
}
