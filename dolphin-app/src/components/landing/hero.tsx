import { useEffect, useRef, useState } from 'react';

import { type AppName, EXAMPLES } from '@/components/landing/examples';
import { HeroAppPills, heroTabId } from '@/components/landing/hero-app-pills';
import { HeroDownload } from '@/components/landing/hero-download';
import { HeroPhone } from '@/components/landing/hero-phone';
import { SarvamBadge } from '@/components/landing/sarvam-badge';
import { TaskBox } from '@/components/landing/task-box';
import { TaskSea } from '@/components/landing/task-sea';

/** The longest example needs half of it, and the rest is there to read what came of it. */
const EXAMPLE_MS = 12_000;
const PANEL_ID = 'hero-example-phone';

const PLACEHOLDERS: Partial<Record<AppName, string>> = {
  Gmail: 'Draft or send an email…',
  Calendar: 'Add or check an event…',
  Sheets: 'Build a spreadsheet…',
  LinkedIn: 'Draft a LinkedIn post…',
  GitHub: 'Open a pull request…',
};

export function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  /** One example after the other, until the visitor stops them or picks one. */
  const [isPlaying, setIsPlaying] = useState(true);
  /** Somebody points at the phone, and may want to read it. */
  const [isHeld, setIsHeld] = useState(false);
  const [isSeen, setIsSeen] = useState(true);
  const isRunning = isPlaying && isSeen && !isHeld;
  const leftRef = useRef(EXAMPLE_MS);

  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const rest = () => {
      if (calm.matches) setIsPlaying(false);
    };
    rest();
    calm.addEventListener('change', rest);
    const sight = new IntersectionObserver(([entry]) => setIsSeen(entry.isIntersecting));
    if (sectionRef.current) sight.observe(sectionRef.current);
    return () => {
      calm.removeEventListener('change', rest);
      sight.disconnect();
    };
  }, []);

  // One that was held goes on with the time that it still had.
  useEffect(() => {
    leftRef.current = EXAMPLE_MS;
  }, [index, isPlaying]);
  useEffect(() => {
    if (!isRunning) return;
    const startedAt = performance.now();
    const timer = setTimeout(() => setIndex((current) => (current + 1) % EXAMPLES.length), leftRef.current);
    return () => {
      clearTimeout(timer);
      leftRef.current = Math.max(0, leftRef.current - (performance.now() - startedAt));
    };
  }, [index, isRunning]);

  function pick(next: number) {
    setIndex(next);
    setIsPlaying(false);
    showPhone();
  }

  /** On a small screen it stands below the message box, and only as much of it as is needed comes into sight. */
  function showPhone() {
    const phone = phoneRef.current?.getBoundingClientRect();
    const page = phoneRef.current?.closest('.landing');
    if (!phone || !page || window.innerWidth >= 1024) return;
    const missing = phone.top + 490 - window.innerHeight + 24;
    if (missing <= 0) return;
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    page.scrollBy({ top: Math.min(missing, phone.top - 84), behavior: isCalm ? 'auto' : 'smooth' });
  }

  const example = EXAMPLES[index];

  return (
    <section ref={sectionRef} className="hero relative isolate overflow-clip">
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
            panelId={PANEL_ID}
            exampleMs={EXAMPLE_MS}
            isPlaying={isPlaying}
            isRunning={isRunning}
            onPick={pick}
            onPlay={setIsPlaying}
            className="enter mt-6 [--delay:165ms]"
          />
          <TaskBox placeholder={PLACEHOLDERS[example.app]} className="enter mt-4 [--delay:200ms]" />
          <HeroDownload className="enter mt-4 [--delay:240ms]" />
          {/* On a small screen it stands under the words, and the sea starts in the middle of it. */}
          <div
            onPointerEnter={({ pointerType }) => setIsHeld(pointerType === 'mouse')}
            onPointerLeave={() => setIsHeld(false)}
            className="mt-12 h-[430px] lg:absolute lg:top-0 lg:right-0 lg:mt-0 lg:h-auto">
            <HeroPhone
              ref={phoneRef}
              id={PANEL_ID}
              labelledBy={heroTabId(example.app)}
              example={example}
              className="enter mx-auto [--delay:240ms]"
            />
          </div>
        </div>
      </div>
      <TaskSea wordsRef={wordsRef} floatRef={phoneRef} />
    </section>
  );
}
