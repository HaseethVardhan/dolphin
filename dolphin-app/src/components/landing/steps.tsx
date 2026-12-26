import { type ReactNode, useEffect, useState } from 'react';

import { Activity } from '@/components/chat/activity';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Appear } from '@/components/ui/motion';
import { REPLY_FAILURES } from '@/lib/chat/errors';
import { THINKING } from '@/lib/chat/labels';

const RETRY_MS = 1200;
const STEP_MS = 2600;
const DOING = ['Checking the time in Tokyo', 'Checking the time in London', 'Typing…'];

/** Goes from one thing to the next, the way it does in a reply. */
function StepDemo() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setTimeout(() => setIndex((index + 1) % DOING.length), STEP_MS);
    return () => clearTimeout(timer);
  }, [index]);

  return <Activity label={DOING[index]} surface="card" />;
}

function PauseDemo() {
  const [isPaused, setIsPaused] = useState(false);

  return (
    <div className="flex min-h-9 items-center justify-between gap-4">
      {isPaused ? (
        <Appear distance={4}>
          <span className="text-[14px] text-soft-foreground">Paused</span>
        </Appear>
      ) : (
        <Activity label={THINKING} surface="card" />
      )}
      <Button
        title={isPaused ? 'Resume' : 'Pause'}
        icon={isPaused ? 'play' : 'pause'}
        onPress={() => setIsPaused(!isPaused)}
      />
    </div>
  );
}

function FailureDemo() {
  const [phase, setPhase] = useState<'failed' | 'trying' | 'answered'>('failed');

  useEffect(() => {
    if (phase !== 'trying') return;
    const timer = setTimeout(() => setPhase('answered'), RETRY_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  if (phase === 'answered') {
    return (
      <Appear className="flex-row items-center justify-between gap-4" distance={4}>
        <p>This time it came through.</p>
        <Button title="Show the error" variant="ghost" onPress={() => setPhase('failed')} />
      </Appear>
    );
  }

  return (
    <Alert
      tone="destructive"
      message={REPLY_FAILURES.unavailable}
      action={
        <Button
          title="Try again"
          icon="retry"
          busyTitle={phase === 'trying' ? 'Trying…' : undefined}
          onPress={() => setPhase('trying')}
        />
      }
    />
  );
}

const STOPS: { title: string; text: string; demo: ReactNode }[] = [
  {
    title: 'You ask',
    text: 'Type it the way you would say it. No commands to learn.',
    demo: (
      <p className="ml-auto w-fit max-w-[85%] rounded-[20px] bg-accent px-3.5 py-2">
        Tokyo mein abhi subah hai kya?
      </p>
    ),
  },
  {
    title: 'You see what it is doing',
    text: 'When Dolphin uses a tool, it says so while it happens. Later you can look up what it did.',
    demo: <StepDemo />,
  },
  {
    title: 'You can pause it',
    text: 'One tap, and it waits. Tap again, and it goes on from where it was.',
    demo: <PauseDemo />,
  },
  {
    title: 'If something fails, it says so',
    text: 'You get told what happened and what to do. Your question stays where it was.',
    demo: <FailureDemo />,
  },
];

export function Steps() {
  return (
    <section
      id="steps"
      className="mx-auto grid w-full max-w-6xl scroll-mt-24 gap-12 px-5 py-20 sm:py-28 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
      <div className="reveal self-start lg:sticky lg:top-36">
        <h2 className="text-[32px]/[36px] font-medium tracking-[-0.035em] sm:text-[44px]/[48px]">
          <span className="text-muted-foreground">It doesn’t just spin.</span> You can follow every
          step.
        </h2>
        <p className="mt-5 max-w-md text-[18px]/[28px] text-soft-foreground">
          One line runs from your question to the answer. These are the same parts you use in the
          app, so go ahead and press them.
        </p>
      </div>

      <ol className="relative">
        <span aria-hidden="true" className="absolute bottom-6 left-[5px] top-3 w-px bg-border" />
        <span
          aria-hidden="true"
          className="line-grows absolute bottom-6 left-[5px] top-3 w-px bg-foreground"
        />
        {STOPS.map(({ title, text, demo }) => (
          <li key={title} className="relative pb-16 pl-10 last:pb-0 sm:pb-24 sm:pl-14">
            <span
              aria-hidden="true"
              className="stop-lights absolute left-0 top-[9px] size-[11px] rounded-full bg-foreground ring-4 ring-background"
            />
            <h3 className="text-[22px]/[28px] font-medium tracking-[-0.02em]">{title}</h3>
            <p className="mt-2 max-w-md text-soft-foreground">{text}</p>
            <div className="mt-6 rounded-2xl border border-border bg-card p-4 sm:p-5">{demo}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
