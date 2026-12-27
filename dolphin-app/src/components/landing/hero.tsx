import { useEffect, useRef, useState } from 'react';

import { type AppName, EXAMPLES } from '@/components/landing/examples';
import { HeroAppPills, heroTabId } from '@/components/landing/hero-app-pills';
import { HeroPhone } from '@/components/landing/hero-phone';
import { SarvamBadge } from '@/components/landing/sarvam-badge';
import { TaskBox } from '@/components/landing/task-box';
import { TaskSea } from '@/components/landing/task-sea';

/** Duration each example stays on screen before advancing to the next app. */
const LOOP_MS = 9500;
const PANEL_ID = 'hero-example-phone';

/** Set to false to remove the subtle auto-loop progress bar inside the active app pill. */
const SHOW_LOOP_PROGRESS = true;
/** Set to false to keep the task input placeholder static ("What do you need done?"). */
const CONTEXTUAL_PLACEHOLDER = true;

const PLACEHOLDERS: Partial<Record<AppName, string>> = {
  Gmail: 'Draft or send an email…',
  Calendar: 'Add or check an event…',
  Sheets: 'Build a spreadsheet…',
  LinkedIn: 'Draft a LinkedIn post…',
  GitHub: 'Open a pull request…',
};

export function Hero() {
  const wordsRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [roundId, setRoundId] = useState(0);
  /** Somebody points at the phone, and may want to read it. */
  const [isHeld, setIsHeld] = useState(false);

  const remainingMsRef = useRef(LOOP_MS);
  const startedAtRef = useRef(0);

  // Reset full loop duration whenever a new app is selected or a new round begins.
  useEffect(() => {
    remainingMsRef.current = LOOP_MS;
  }, [index, roundId]);

  // Continue looping automatically, pausing cleanly while the user points at the phone.
  useEffect(() => {
    if (isHeld) return;
    startedAtRef.current = performance.now();
    const timer = window.setTimeout(() => {
      setIndex((current) => (current + 1) % EXAMPLES.length);
      setRoundId((current) => current + 1);
    }, remainingMsRef.current);

    return () => {
      window.clearTimeout(timer);
      const elapsed = performance.now() - startedAtRef.current;
      remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
    };
  }, [index, roundId, isHeld]);

  function handleSelect(nextIndex: number) {
    setIndex(nextIndex);
    setRoundId((current) => current + 1);

    // On narrow viewports where the phone sits below the input, gently nudge it only enough to reveal the chat and result card.
    if (window.innerWidth < 1024 && phoneRef.current) {
      const rect = phoneRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const needed = rect.top + 490 - viewportHeight + 24;
      if (needed > 0) {
        const scroller = phoneRef.current.closest<HTMLElement>('.landing');
        const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (scroller) {
          const maxScroll = scroller.scrollTop + rect.top - 84;
          const targetTop = Math.min(scroller.scrollTop + needed, maxScroll);
          scroller.scrollTo({ top: Math.max(0, targetTop), behavior: isCalm ? 'auto' : 'smooth' });
        } else {
          window.scrollBy({ top: needed, behavior: isCalm ? 'auto' : 'smooth' });
        }
      }
    }
  }

  const activeExample = EXAMPLES[index];

  return (
    <section className="hero relative isolate overflow-clip">
      <div className="mx-auto w-full max-w-6xl px-5 pb-72 pt-24 sm:pt-32">
        <div ref={wordsRef} className="relative">
          <SarvamBadge className="enter mb-5 [--delay:0ms]" />
          <h1 className="text-[clamp(2.25rem,11vw,2.75rem)]/[1.02] sm:text-[clamp(2.75rem,6.1vw,5.5rem)]/[1.02]">
            <span className="enter block [--delay:40ms]">Hand over the task.</span>
            <span className="enter block [--delay:100ms]">Get back the work.</span>
          </h1>
          <p className="enter mt-5 max-w-[33rem] text-pretty text-[16px]/[24px] text-soft-foreground [--delay:120ms] sm:text-[18px]/[27px]">
            Your personal AI agent for life and work.
          </p>
          <HeroAppPills
            examples={EXAMPLES}
            activeIndex={index}
            roundId={roundId}
            panelId={PANEL_ID}
            loopMs={LOOP_MS}
            isPaused={isHeld}
            showProgress={SHOW_LOOP_PROGRESS}
            onSelect={handleSelect}
            className="enter mt-6 [--delay:165ms]"
          />
          <TaskBox
            placeholder={CONTEXTUAL_PLACEHOLDER ? PLACEHOLDERS[activeExample.app] : undefined}
            className="enter mt-4 [--delay:200ms]"
          />
          {/* On a small screen it stands under the words, and the sea starts in the middle of it. */}
          <div
            onPointerEnter={({ pointerType }) => {
              if (pointerType === 'mouse') setIsHeld(true);
            }}
            onPointerLeave={() => setIsHeld(false)}
            className="mt-12 h-[430px] lg:absolute lg:top-0 lg:right-0 lg:mt-0 lg:h-auto">
            <HeroPhone
              ref={phoneRef}
              id={PANEL_ID}
              labelledBy={heroTabId(activeExample.app)}
              example={activeExample}
              className="enter mx-auto [--delay:240ms]"
            />
          </div>
        </div>
      </div>
      <TaskSea wordsRef={wordsRef} floatRef={phoneRef} />
    </section>
  );
}
