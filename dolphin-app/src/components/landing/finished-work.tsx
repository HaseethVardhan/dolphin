import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { DotScene } from '@/components/landing/dot-scene';
import { Leap, LEAP_STILL_AT } from '@/components/landing/leap';
import { Playback } from '@/components/landing/playback';
import { SectionHeading } from '@/components/landing/section-heading';
import { FINISHED_TASKS } from '@/components/landing/tasks';

export function FinishedWork() {
  const [index, setIndex] = useState(0);
  const [isSeen, setIsSeen] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const task = FINISHED_TASKS[index];

  // It starts when there is someone to watch it.
  useEffect(() => {
    if (!stageRef.current) return;
    const sight = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setIsSeen(true);
        sight.disconnect();
      },
      { threshold: 0.3 },
    );
    sight.observe(stageRef.current);
    return () => sight.disconnect();
  }, []);

  function handleKeyDown(event: KeyboardEvent) {
    const last = FINISHED_TASKS.length - 1;
    const next = {
      ArrowDown: index === last ? 0 : index + 1,
      ArrowUp: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setIndex(next);
    tabsRef.current?.querySelectorAll<HTMLElement>('[role=tab]')[next].focus();
  }

  return (
    <section
      id="work"
      className="mx-auto grid w-full max-w-6xl grid-cols-1 scroll-mt-16 gap-x-20 px-5 pb-24 pt-20 sm:pt-28 lg:pt-44 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:pb-32">
      <div className="lg:order-last">
        <SectionHeading lines={['This is what', 'comes back.']}>
          Four tasks across your apps and languages. Ask once, and the work comes back finished.
        </SectionHeading>
        <div
          ref={tabsRef}
          role="tablist"
          aria-label="Example tasks"
          aria-orientation="vertical"
          onKeyDown={handleKeyDown}
          className="mt-10 border-t border-border lg:mt-14">
          {FINISHED_TASKS.map(({ id, label, language, seconds }, at) => (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={at === index}
              aria-controls="finished-task"
              tabIndex={at === index ? 0 : -1}
              onClick={() => setIndex(at)}
              className="task-tab flex min-h-14 w-full cursor-pointer items-center justify-between gap-4 border-b border-border py-3 text-left text-[17px]/[22px] font-medium tracking-[-0.015em] text-soft-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground aria-selected:text-foreground sm:gap-6 sm:text-[18px]/[24px]">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span>{label}</span>
                <span className="text-[13px]/[18px] font-normal tracking-normal text-soft-foreground">
                  {language}
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap text-[14px] font-normal tabular-nums tracking-normal text-soft-foreground">
                {seconds} seconds
              </span>
            </button>
          ))}
        </div>
        <p className="mt-4 text-[14px]/[22px] text-soft-foreground">
          Just a few examples — plus Marathi, Tamil, Gujarati, Kannada, Malayalam, Punjabi and Odia
          across{' '}
          <a
            href="#words"
            className="underline decoration-border-strong underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground">
            ten Indian languages and English
          </a>
          .
        </p>
      </div>
      <div ref={stageRef} className="relative isolate mt-20 sm:mt-28 lg:mt-1.5">
        {isSeen ? (
          <DotScene
            key={task.id}
            scene={Leap}
            stillAt={LEAP_STILL_AT}
            className="pointer-events-none absolute! inset-x-0 bottom-full -z-10 h-28 sm:h-40"
          />
        ) : null}
        <div
          id="finished-task"
          role="tabpanel"
          aria-labelledby={`tab-${task.id}`}
          className="finished-task h-full rounded-[24px] border border-border bg-card text-[16px]/[25px] shadow-float">
          {isSeen ? <Playback key={task.id} task={task} /> : null}
        </div>
      </div>
    </section>
  );
}
