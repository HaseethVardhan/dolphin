import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { Reply } from '@/components/chat/reply';
import { StepList } from '@/components/chat/reply-tray';
import { BUBBLE, BUBBLE_PLACE } from '@/components/chat/rise';
import { Painting } from '@/components/landing/painting';
import { FINISHED_TASKS, type FinishedTask } from '@/components/landing/tasks';
import { LogoMark } from '@/components/ui/logo-mark';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { toAgentStep } from '@/lib/chat/labels';
import type { AssistantMessage, ToolStep } from '@/lib/chat/types';

const STEP_MS = 1700;

type Answer = Pick<AssistantMessage, 'status' | 'steps' | 'text' | 'isRetrying'>;

/** The task once `done` of its steps are finished. After the last one comes the reply. */
function answerOf({ steps, answer }: FinishedTask, done: number): Answer {
  const isFinished = done >= steps.length;
  return {
    status: isFinished ? 'finished' : 'working',
    steps: steps.slice(0, done + 1).map(
      ({ tool, subject }, index): ToolStep => ({
        id: String(index),
        tool,
        subject,
        status: index < done ? 'done' : 'running',
        at: 0,
      }),
    ),
    text: isFinished ? answer : '',
    isRetrying: false,
  };
}

/** Plays a task the way the app shows it, only faster than it was. */
export function Playback({ task }: { task: FinishedTask }) {
  const [done, setDone] = useState(0);
  const answer = answerOf(task, done);
  const isFinished = answer.status === 'finished';

  useEffect(() => {
    if (done >= task.steps.length) return;
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => setDone(isCalm ? task.steps.length : done + 1), isCalm ? 0 : STEP_MS);
    return () => clearTimeout(timer);
  }, [task, done]);

  return (
    <>
      <div className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border px-5 sm:px-6">
        <span className="flex items-center gap-2.5 font-medium">
          <LogoMark />
          Dolphin
        </span>
        <span className="text-[14px] tabular-nums text-soft-foreground">
          {isFinished ? `Done in ${task.seconds} seconds` : 'Working on it'}
        </span>
      </div>
      <div aria-live="polite" className="flex flex-1 flex-col gap-4 p-5 sm:p-6">
        <Appear className={cn(BUBBLE_PLACE, BUBBLE, 'px-3.5 py-2')}>
          <Text variant="message">{task.question}</Text>
        </Appear>
        <Reply message={answer} surface="card">
          <StepList steps={answer.steps.map(toAgentStep)} />
        </Reply>
      </div>
    </>
  );
}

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
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setIndex(next);
    tabsRef.current?.querySelectorAll<HTMLElement>('[role=tab]')[next].focus();
  }

  return (
    <section id="work" className="scroll-mt-20 px-2 pt-14 sm:px-3 sm:pt-20">
      <div className="reveal mx-auto max-w-6xl px-3 sm:px-5">
        <h2 className="max-w-2xl text-[36px]/[40px] sm:text-[56px]/[60px]">
          <span className="block">Not a chat about it.</span> The finished thing.
        </h2>
        <p className="mt-5 max-w-xl text-[18px]/[28px] text-soft-foreground">
          We gave Dolphin these four tasks on 26 December 2026. The replies are its own, cut shorter
          to fit.
        </p>
      </div>

      <div
        ref={stageRef}
        className="relative isolate mt-10 overflow-clip rounded-[22px] sm:mt-14 sm:rounded-[28px]">
        <div aria-hidden="true" className="deep absolute inset-0 -z-10">
          <Painting name="pourville" sizes="(max-width: 640px) 1100px, 110vw" className="object-[50%_40%]" />
        </div>
        <div aria-hidden="true" className="absolute inset-0 -z-10 dark:bg-black/35" />
        <div className="mx-auto max-w-[820px] px-3 pt-5 sm:px-6 sm:pt-12">
          <div
            ref={tabsRef}
            role="tablist"
            aria-label="Finished tasks"
            onKeyDown={handleKeyDown}
            className="task-tabs mx-auto flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-background p-1">
            {FINISHED_TASKS.map(({ id, label }, at) => (
              <button
                key={id}
                id={`tab-${id}`}
                type="button"
                role="tab"
                aria-selected={at === index}
                aria-controls="finished-task"
                tabIndex={at === index ? 0 : -1}
                onClick={() => setIndex(at)}
                className={cn(
                  'key h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-full px-4 text-[14px] font-medium pointer-coarse:h-11',
                  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground',
                  at === index
                    ? 'bg-primary text-primary-foreground'
                    : 'text-soft-foreground hover:bg-accent hover:text-foreground',
                )}>
                {label}
              </button>
            ))}
          </div>
          <div
            id="finished-task"
            role="tabpanel"
            aria-labelledby={`tab-${task.id}`}
            className="finished-task mt-5 flex flex-col rounded-t-[20px] bg-card text-[16px]/[25px] shadow-float sm:mt-8">
            {isSeen ? <Playback key={task.id} task={task} /> : null}
          </div>
        </div>
      </div>
    </section>
  );
}
