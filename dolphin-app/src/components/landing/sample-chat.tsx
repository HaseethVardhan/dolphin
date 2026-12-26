import { useEffect, useRef, useState } from 'react';

import { Reply } from '@/components/chat/reply';
import { BUBBLE, BUBBLE_PLACE } from '@/components/chat/rise';
import { type Sample, SAMPLES } from '@/components/landing/samples';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { AssistantMessage } from '@/lib/chat/types';

const STEP_MS = 1500;
const THINKING_MS = 700;

type Answer = Pick<AssistantMessage, 'status' | 'steps' | 'text' | 'isRetrying'>;

function answerOf(sample: Sample, isWritten: boolean): Answer {
  const status = isWritten ? 'done' : 'running';
  return {
    status: isWritten ? 'finished' : 'working',
    steps: sample.usesClock
      ? [{ id: 'clock', tool: 'getCurrentTime', status, subject: 'London', at: 0 }]
      : [],
    text: isWritten ? sample.answer() : '',
    isRetrying: false,
  };
}

/** Plays one sample the way the app shows a real reply. */
function Conversation({ sample }: { sample: Sample }) {
  const [answer, setAnswer] = useState(() => answerOf(sample, false));

  useEffect(() => {
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(
      () => setAnswer(answerOf(sample, true)),
      isCalm ? 0 : sample.usesClock ? STEP_MS : THINKING_MS,
    );
    return () => clearTimeout(timer);
  }, [sample]);

  return (
    <div className="flex flex-col gap-4">
      <Appear className={cn(BUBBLE_PLACE, BUBBLE, 'px-3.5 py-2')}>
        <Text variant="message">{sample.question}</Text>
      </Appear>
      <Reply message={answer} surface="card" />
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
              'key h-8 cursor-pointer rounded-full border px-3 text-[13px] font-medium pointer-coarse:h-10',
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
