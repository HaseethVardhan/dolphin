import { useEffect, useState } from 'react';

import { Reply } from '@/components/chat/reply';
import { BUBBLE, BUBBLE_PLACE } from '@/components/chat/rise';
import type { FinishedTask } from '@/components/landing/tasks';
import { Appear } from '@/components/ui/motion';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import type { AssistantMessage, ToolStep } from '@/lib/chat/types';

const STEP_MS = 1700;

type Answer = Pick<AssistantMessage, 'status' | 'steps' | 'text' | 'isRetrying'>;

/** The task once `done` of its steps are finished. After the last one comes the reply. */
function answerOf({ steps, answer }: Pick<FinishedTask, 'steps' | 'answer'>, done: number): Answer {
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

/** Goes through a task the way the app does, only faster than it was. */
export function usePlayback(task: Pick<FinishedTask, 'steps' | 'answer'>, stepMs = STEP_MS): Answer {
  const [done, setDone] = useState(0);

  useEffect(() => {
    if (done >= task.steps.length) return;
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => setDone(isCalm ? task.steps.length : done + 1), isCalm ? 0 : stepMs);
    return () => clearTimeout(timer);
  }, [task, done, stepMs]);

  return answerOf(task, done);
}

/** A task as it looks in the chat. */
export function Playback({ task }: { task: FinishedTask }) {
  const answer = usePlayback(task);

  return (
    <div aria-live="polite" className="flex flex-col gap-4 p-5 sm:p-7">
      <Appear className={cn(BUBBLE_PLACE, BUBBLE, 'px-3.5 py-2')}>
        <Text variant="message">{task.question}</Text>
      </Appear>
      <Reply message={answer} surface="card" />
    </div>
  );
}
