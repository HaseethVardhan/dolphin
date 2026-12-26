import { useRef } from 'react';

import { TaskBox } from '@/components/landing/task-box';
import { TaskSea } from '@/components/landing/task-sea';

export function Hero() {
  const wordsRef = useRef<HTMLDivElement>(null);

  return (
    <section className="hero relative isolate overflow-clip">
      <div className="mx-auto w-full max-w-6xl px-5 pb-72 pt-32 sm:pt-40">
        <div ref={wordsRef}>
          <h1 className="text-[clamp(2.25rem,11vw,2.75rem)]/[1.02] sm:text-[clamp(2.75rem,6.1vw,5.5rem)]/[1.02]">
            <span className="enter block">Hand over the task.</span>
            <span className="enter block [--delay:70ms]">Get back the work.</span>
          </h1>
          <p className="enter mt-7 max-w-[33rem] text-[18px]/[28px] text-soft-foreground [--delay:130ms]">
            Dolphin is a personal agent for life and work. It searches, reads, compares, plans and
            writes, and shows you every step.
          </p>
          <TaskBox className="enter mt-8 [--delay:190ms]" />
        </div>
      </div>
      <TaskSea wordsRef={wordsRef} />
    </section>
  );
}
