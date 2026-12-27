import { useRef, useState } from 'react';

import { EXAMPLES } from '@/components/landing/examples';
import { HeroPhone } from '@/components/landing/hero-phone';
import { TaskBox } from '@/components/landing/task-box';
import { TaskSea } from '@/components/landing/task-sea';

export function Hero() {
  const wordsRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  /** Somebody points at the phone, and may want to read it. */
  const isHeldRef = useRef(false);

  return (
    <section className="hero relative isolate overflow-clip">
      <div className="mx-auto w-full max-w-6xl px-5 pb-72 pt-32 sm:pt-40">
        <div ref={wordsRef} className="relative">
          <h1 className="text-[clamp(2.25rem,11vw,2.75rem)]/[1.02] sm:text-[clamp(2.75rem,6.1vw,5.5rem)]/[1.02]">
            <span className="enter block">Hand over the task.</span>
            <span className="enter block [--delay:70ms]">Get back the work.</span>
          </h1>
          <p className="enter mt-7 max-w-[33rem] text-pretty text-[18px]/[28px] text-soft-foreground [--delay:130ms]">
            Dolphin is a personal agent for life and work. It works right in your Gmail, Calendar,
            Sheets, GitHub and LinkedIn.
          </p>
          <TaskBox className="enter mt-8 [--delay:190ms]" />
          {/* On a small screen it stands under the words, and the sea starts in the middle of it. */}
          <div
            onPointerEnter={({ pointerType }) => (isHeldRef.current = pointerType === 'mouse')}
            onPointerLeave={() => (isHeldRef.current = false)}
            className="mt-12 h-[430px] lg:absolute lg:-top-8 lg:right-0 lg:mt-0 lg:h-auto">
            <HeroPhone ref={phoneRef} example={EXAMPLES[index]} className="enter mx-auto [--delay:240ms]" />
          </div>
        </div>
      </div>
      <TaskSea
        wordsRef={wordsRef}
        floatRef={phoneRef}
        onRound={() => {
          if (!isHeldRef.current) setIndex((current) => (current + 1) % EXAMPLES.length);
        }}
      />
    </section>
  );
}
