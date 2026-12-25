import type { AgentStep, AssistantMessage, ToolStep } from '@/lib/chat/types';

const TOOL_LABELS: Record<string, Record<ToolStep['status'], string>> = {
  getCurrentTime: {
    running: 'Checking the time',
    done: 'Checked the time',
    failed: 'Could not check the time',
  },
};
const OTHER_TOOL: Record<ToolStep['status'], string> = {
  running: 'Using a tool',
  done: 'Used a tool',
  failed: 'A tool did not work',
};

export const THINKING: AgentStep = { id: 'activity', label: 'Thinking', status: 'running' };

export function toAgentStep({ id, tool, status }: ToolStep): AgentStep {
  return { id, status, label: (TOOL_LABELS[tool] ?? OTHER_TOOL)[status] };
}

/** What a reply is doing when neither its text nor a tool shows it. */
export function activityOf(
  { status, steps, text, isRetrying }: AssistantMessage,
  isConnectionLost: boolean,
): AgentStep | null {
  if (status !== 'working') return null;

  if (isConnectionLost) return { ...THINKING, label: 'Connection lost. Reconnecting' };
  if (isRetrying) return { ...THINKING, label: 'Taking longer than usual. Trying again' };
  if (text || steps.some((step) => step.status === 'running')) return null;
  return THINKING;
}

/** Names the day a message was written, the way people say it. */
export function dayLabel(date: Date, today: Date): string {
  const daysAgo = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() !== today.getFullYear() && { year: 'numeric' }),
  });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
