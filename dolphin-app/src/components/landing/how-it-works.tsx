import { type ReactNode, useEffect, useState } from 'react';

import { Activity } from '@/components/chat/activity';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { toAgentStep } from '@/lib/chat/labels';

const STEP_MS = 2800;
const STEPS = [
  { tool: 'searchWeb', subject: 'senior citizen health insurance India' },
  { tool: 'readWebPages', subject: 'irdai.gov.in' },
];
const DOING = [
  ...STEPS.map((step) => toAgentStep({ ...step, id: '', status: 'running', at: 0 }).label),
  'Making a table…',
];

/** Goes from one step to the next, the way it does in a reply. */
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
          <span className="text-[14px] text-soft-foreground">Paused where it was</span>
        </Appear>
      ) : (
        <Activity label="Typing…" surface="card" />
      )}
      <Button
        title={isPaused ? 'Resume' : 'Pause'}
        icon={isPaused ? 'play' : 'pause'}
        onPress={() => setIsPaused(!isPaused)}
      />
    </div>
  );
}

const SOURCES = [
  { name: 'City Palace, Jaipur', site: 'citypalace.org', href: 'https://citypalace.org/visit' },
  { name: 'LPG price in Pune', site: 'ndtv.com', href: 'https://www.ndtv.com/lpg-price/lpg-price-in-pune-city' },
];

function Sources() {
  return (
    <ul className="-my-1">
      {SOURCES.map(({ name, site, href }) => (
        <li key={site} className="border-b border-border last:border-0">
          <a
            href={href}
            rel="noreferrer"
            target="_blank"
            className="flex items-center gap-3 rounded-sm py-2.5 text-[14px] hover:underline hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-foreground">
            <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
            <span className="text-soft-foreground">{site}</span>
            <Icon name="arrowOut" size={14} className="shrink-0 text-muted-foreground" />
            <span className="sr-only">, opens in a new tab</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

const WHILE_AWAY = [
  { when: '9:41', what: 'You hand over the task' },
  { when: '9:42', what: 'You lose signal in the metro' },
  { when: '9:43', what: 'The reply is ready and saved' },
];

function WhileAway() {
  return (
    <ol>
      {WHILE_AWAY.map(({ when, what }, index) => (
        <li key={when} className="flex items-center gap-4 border-b border-border py-2.5 text-[14px] last:border-0 last:pb-0 first:pt-0">
          <span className="w-9 tabular-nums text-soft-foreground">{when}</span>
          <span className={index === WHILE_AWAY.length - 1 ? 'font-medium' : undefined}>{what}</span>
        </li>
      ))}
    </ol>
  );
}

const PROMISES: { title: string; text: string; demo: ReactNode; isWide: boolean }[] = [
  {
    title: 'See every step as it happens',
    text: 'What it searches for, what it reads, what it is writing. Later you can look it all up beside the reply.',
    demo: <StepDemo />,
    isWide: true,
  },
  {
    title: 'Stop it any time',
    text: 'One tap and it waits. Tap again and it goes on from the same word.',
    demo: <PauseDemo />,
    isWide: false,
  },
  {
    title: 'Check where it came from',
    text: 'Facts from the web come with a link to the page.',
    demo: <Sources />,
    isWide: false,
  },
  {
    title: 'Leave. It keeps working.',
    text: 'The work happens on our servers, not on your phone. Close the app or lose your connection, and it still gets done.',
    demo: <WhileAway />,
    isWide: true,
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="mx-auto w-full max-w-6xl scroll-mt-20 px-5 py-20 sm:py-32">
      <h2 className="reveal max-w-2xl text-[36px]/[40px] sm:text-[56px]/[60px]">
        You can let go of it. <span className="block">You can also watch.</span>
      </h2>
      <ul className="reveal mt-10 grid grid-cols-1 gap-3 sm:mt-14 lg:grid-cols-12">
        {PROMISES.map(({ title, text, demo, isWide }) => (
          <li
            key={title}
            className={cn(
              'flex flex-col justify-between gap-8 rounded-[20px] bg-muted p-2',
              isWide ? 'lg:col-span-7' : 'lg:col-span-5',
            )}>
            <div className="px-4 pt-4 sm:px-5 sm:pt-5">
              <h3 className="text-[22px]/[28px] font-medium tracking-[-0.02em]">{title}</h3>
              <p className="mt-2 max-w-md text-soft-foreground">{text}</p>
            </div>
            <div className="rounded-[14px] border border-border bg-card p-4">{demo}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
