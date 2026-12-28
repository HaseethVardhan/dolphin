import { useEffect, useState } from 'react';

import type { AppName, Example } from '@/components/landing/examples';
import type { ConnectorId } from '@/lib/connectors/api';
import type { Approval, AssistantMessage, ToolStep } from '@/lib/chat/types';

/** What the app calls them. */
const IDS: Record<AppName, ConnectorId> = {
  Gmail: 'gmail',
  Calendar: 'google_calendar',
  Drive: 'google_drive',
  Docs: 'google_docs',
  Sheets: 'google_sheets',
  GitHub: 'github',
  LinkedIn: 'linkedin',
};

/** `ask` is long enough to read the card. */
const LASTS_MS = { look: 1300, ask: 2600, agree: 260, do: 1100, done: Infinity };

type Moment = keyof typeof LASTS_MS;

/** Dolphin looks things up, asks, gets its yes, and only then takes its last step. */
export function momentsOf({ steps }: Pick<Example, 'steps'>): Moment[] {
  return [...steps.slice(1).map(() => 'look' as const), 'ask', 'agree', 'do', 'done'];
}

interface ShownExample {
  message: Pick<AssistantMessage, 'status' | 'steps' | 'text' | 'isRetrying' | 'approvals'>;
  /** What Dolphin asks now, and whether the yes is being pressed. */
  question: { approval: Approval; isPressed: boolean } | null;
}

/** How the app looks at one moment of an example. */
export function exampleAt(example: Example, at: number): ShownExample {
  const { app, steps, card, answer } = example;
  const moment = momentsOf(example)[at];
  const isAsking = moment === 'ask' || moment === 'agree';
  const isDone = moment === 'done';
  const last = steps.length - 1;
  const running = Math.min(at, last);
  const approval: Approval = {
    id: app,
    tool: steps[last].tool,
    subject: steps[last].subject,
    app: { id: IDS[app], name: app, account: app },
    status: isAsking ? 'pending' : 'approved',
    isAlways: false,
    outcome: isAsking ? null : isDone ? 'done' : 'running',
    at: 0,
    card: isAsking ? { ...card, hint: null, isWarning: false, isRisky: false } : null,
    scope: null,
  };

  return {
    message: {
      status: isDone ? 'finished' : isAsking ? 'waiting' : 'working',
      steps: steps.slice(0, running + 1).map(
        ({ tool, subject }, index): ToolStep => ({
          id: String(index),
          tool,
          subject,
          status: index < running || isDone ? 'done' : isAsking ? 'waiting' : 'running',
          at: 0,
        }),
      ),
      text: isDone ? answer : '',
      isRetrying: false,
      approvals: moment === 'do' || isDone ? [approval] : [],
    },
    question: isAsking ? { approval, isPressed: moment === 'agree' } : null,
  };
}

/** Goes through an example the way the app does, only faster than it was. */
export function useExample(example: Example): ShownExample {
  const [at, setAt] = useState(0);
  const moments = momentsOf(example);
  const lasts = LASTS_MS[moments[at]];
  const end = moments.length - 1;

  useEffect(() => {
    if (lasts === Infinity) return;
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => setAt(isCalm ? end : at + 1), isCalm ? 0 : lasts);
    return () => clearTimeout(timer);
  }, [at, end, lasts]);

  return exampleAt(example, at);
}
