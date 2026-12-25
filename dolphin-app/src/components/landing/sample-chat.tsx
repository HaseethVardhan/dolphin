import { useEffect, useRef, useState } from 'react';

import { ProgressTrail } from '@/components/chat/progress-trail';
import { RichText } from '@/components/chat/rich-text';
import { type Sample, SAMPLES } from '@/components/landing/samples';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import type { AgentStep } from '@/lib/chat/types';

const STEP_MS = 1100;
const THINKING_MS = 800;
const WORD_MS = 42;
const THINKING: AgentStep = { id: 'thinking', label: 'Thinking', status: 'running' };

function clockStep(isDone: boolean): AgentStep {
  return isDone
    ? { id: 'clock', label: 'Checked the time', status: 'done' }
    : { id: 'clock', label: 'Checking the time', status: 'running' };
}

/** Plays one sample the way the app shows a real reply: a step, then the words as they come. */
function Conversation({ sample }: { sample: Sample }) {
  const [words, setWords] = useState<string[] | null>(null);
  const [shown, setShown] = useState(0);
  const isAnswering = words !== null;
  const isDone = isAnswering && shown >= words.length;

  useEffect(() => {
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(
      () => {
        const next = sample.answer().split(/(?<=\s)/);
        setWords(next);
        if (isCalm) setShown(next.length);
      },
      isCalm ? 0 : sample.usesClock ? STEP_MS : THINKING_MS,
    );
    return () => clearTimeout(timer);
  }, [sample]);

  useEffect(() => {
    if (!isAnswering || isDone) return;
    const timer = setTimeout(() => setShown((count) => count + 1), WORD_MS);
    return () => clearTimeout(timer);
  }, [isAnswering, isDone, shown]);

  const steps = sample.usesClock ? [clockStep(isAnswering)] : isAnswering ? [] : [THINKING];

  return (
    <div className="flex flex-col gap-4">
      <Appear className="max-w-[85%] self-end rounded-2xl bg-accent px-4 py-2.5">
        <p>{sample.question}</p>
      </Appear>
      <div className="flex flex-col gap-3">
        {steps.length > 0 ? <ProgressTrail steps={steps} isWorking /> : null}
        {isAnswering ? <RichText text={words.slice(0, shown).join('')} /> : null}
      </div>
    </div>
  );
}

export function SampleChat() {
  const [sampleId, setSampleId] = useState(SAMPLES[0].id);
  const [round, setRound] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const sample = SAMPLES.find(({ id }) => id === sampleId) ?? SAMPLES[0];

  return (
    <div className="overflow-hidden rounded-[20px] border border-border/60 bg-card text-[16px]/[25px] text-foreground shadow-float">
      <div className="flex h-12 items-center justify-between border-b border-border px-5 text-[14px]">
        <span className="font-medium">Try a question</span>
        <span className="text-muted-foreground">Sample replies</span>
      </div>
      <div aria-live="polite" className="h-[248px] overflow-hidden p-5">
        <Conversation key={`${sampleId}-${round}`} sample={sample} />
      </div>
      <div
        ref={listRef}
        role="group"
        aria-label="Sample questions"
        className="flex flex-wrap gap-1.5 border-t border-border bg-background p-3">
        {SAMPLES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === sampleId}
            onClick={() => {
              setSampleId(id);
              setRound((count) => count + 1);
            }}
            className={cn(
              'key h-8 cursor-pointer rounded-lg border px-2.5 text-[13px] font-medium pointer-coarse:h-10',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
              id === sampleId
                ? 'border-foreground bg-card text-foreground'
                : 'border-border-strong bg-card text-soft-foreground hover:border-control hover:text-foreground',
            )}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
