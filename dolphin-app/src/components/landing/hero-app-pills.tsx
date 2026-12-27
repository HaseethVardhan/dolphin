import { type CSSProperties, type KeyboardEvent, useRef } from 'react';

import { AppLogo } from '@/components/landing/app-logo';
import type { Example } from '@/components/landing/examples';
import { cn } from '@/components/ui/styles';

interface HeroAppPillsProps {
  examples: Example[];
  activeIndex: number;
  /** Incremented on every click or cycle reset so the progress animation restarts from zero. */
  roundId: number;
  /** Controls which panel id the tabs announce they control. */
  panelId: string;
  /** Length of each auto-advance cycle, in milliseconds. */
  loopMs: number;
  /** Pause the active progress bar (e.g. while pointing at the phone mockup). */
  isPaused: boolean;
  /** Toggleable subtle progress bar inside the active pill. */
  showProgress: boolean;
  onSelect: (index: number) => void;
  className?: string;
}

export function heroTabId(app: Example['app']): string {
  return `hero-tab-${app.toLowerCase()}`;
}

/** Outlined/tinted app pills above the task input. Clicking jumps to that app and continues the loop. */
export function HeroAppPills({
  examples,
  activeIndex,
  roundId,
  panelId,
  loopMs,
  isPaused,
  showProgress,
  onSelect,
  className,
}: HeroAppPillsProps) {
  const listRef = useRef<HTMLDivElement>(null);

  function selectAndFocus(next: number, focus = false) {
    onSelect(next);
    const list = listRef.current;
    const tab = list?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next];
    if (!list || !tab) return;
    if (focus) tab.focus({ preventScroll: true });
    // Scroll only the horizontal pill strip so we never cancel vertical smooth-scroll on the page.
    if (list.scrollWidth > list.clientWidth) {
      const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const listRect = list.getBoundingClientRect();
      const tabRect = tab.getBoundingClientRect();
      const pad = 20;
      let targetLeft = list.scrollLeft;
      if (tabRect.left < listRect.left + pad) {
        targetLeft += tabRect.left - (listRect.left + pad);
      } else if (tabRect.right > listRect.right - pad) {
        targetLeft += tabRect.right - (listRect.right - pad);
      }
      if (targetLeft !== list.scrollLeft) {
        list.scrollTo({ left: Math.max(0, targetLeft), behavior: isCalm ? 'auto' : 'smooth' });
      }
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    const last = examples.length - 1;
    const next = {
      ArrowRight: activeIndex === last ? 0 : activeIndex + 1,
      ArrowLeft: activeIndex === 0 ? last : activeIndex - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectAndFocus(next, true);
  }

  return (
    <div
      ref={listRef}
      className={cn(
        'app-pills flex w-[calc(100%+2.5rem)] max-w-none snap-x snap-proximity flex-nowrap items-center gap-1.5 overflow-x-auto py-1 sm:w-full sm:max-w-[600px] sm:flex-wrap sm:overflow-visible',
        className,
      )}>
      <div
        role="tablist"
        aria-label="Choose an app example"
        aria-orientation="horizontal"
        onKeyDown={handleKeyDown}
        className="flex shrink-0 items-center gap-1.5 sm:flex-wrap">
        {examples.map(({ app }, index) => {
          const isActive = index === activeIndex;
          return (
            <button
              key={app}
              id={heroTabId(app)}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={panelId}
              tabIndex={isActive ? 0 : -1}
              onClick={() => selectAndFocus(index)}
              className={cn(
                'app-pill relative inline-flex h-10 shrink-0 cursor-pointer snap-start items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-full border px-3 text-[14px]/[18px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
                isActive
                  ? 'border-foreground/30 bg-accent text-foreground shadow-thumb'
                  : 'border-border bg-card/75 text-soft-foreground hover:border-border-strong hover:bg-card hover:text-foreground',
              )}>
              <span className="flex w-4 shrink-0 items-center justify-center [&>span]:scale-[0.82]">
                <AppLogo app={app} />
              </span>
              <span>{app}</span>
              {showProgress && isActive ? (
                <span
                  key={`${app}-${roundId}`}
                  aria-hidden="true"
                  data-paused={isPaused || undefined}
                  style={{ '--loop-ms': `${loopMs}ms` } as CSSProperties}
                  className="app-pill-progress pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-foreground/35"
                />
              ) : null}
            </button>
          );
        })}
      </div>
      <a
        href="#with"
        aria-label="Drive, Docs, and more app integrations"
        title="Drive, Docs and more"
        className="app-pill inline-flex h-10 shrink-0 snap-start items-center whitespace-nowrap rounded-full border border-dashed border-border-strong/80 px-3 text-[13px]/[18px] font-medium text-soft-foreground hover:border-foreground/40 hover:bg-card/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground">
        + more
      </a>
    </div>
  );
}
