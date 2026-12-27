import type { MemoryItem } from '@/lib/memory/api';

const UNITS: Record<string, [every: string, unit: string]> = {
  HOURLY: ['every hour', 'hours'],
  DAILY: ['every day', 'days'],
  WEEKLY: ['every week', 'weeks'],
  MONTHLY: ['every month', 'months'],
  YEARLY: ['every year', 'years'],
};
const DAYS: Record<string, string> = {
  MO: 'Mon',
  TU: 'Tue',
  WE: 'Wed',
  TH: 'Thu',
  FR: 'Fri',
  SA: 'Sat',
  SU: 'Sun',
};

/** What an RFC 5545 rule means, as far as it fits in a line: "Repeats every week on Mon, Wed". */
export function describeRepeat(rule: string): string {
  const parts = new Map(
    rule
      .replace(/^RRULE:/i, '')
      .toUpperCase()
      .split(';')
      .map((part) => part.split('=') as [string, string]),
  );
  const unit = UNITS[parts.get('FREQ') ?? ''];
  if (!unit) return 'Repeats';
  const interval = Number(parts.get('INTERVAL') ?? 1);
  const days = (parts.get('BYDAY') ?? '').split(',').flatMap((day) => DAYS[day] ?? []);
  return `Repeats ${interval > 1 ? `every ${interval} ${unit[1]}` : unit[0]}${days.length > 0 ? ` on ${days.join(', ')}` : ''}`;
}

/** When a reminder comes, in a line: "Due 5 Jan, 09:00 · Repeats every day". */
export function describeWhen({ reminder, data }: Pick<MemoryItem, 'reminder' | 'data'>): string {
  if (!reminder) return '';
  if (reminder.triggerType === 'topic') {
    return `When ${typeof data.trigger === 'string' ? data.trigger : 'its topic'} comes up`;
  }
  const due = reminder.dueAt && new Date(reminder.dueAt);
  const isThisYear = due && due.getFullYear() === new Date().getFullYear();
  const day = due
    ? `Due ${due.toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        ...(!isThisYear && { year: 'numeric' }),
        hour: 'numeric',
        minute: '2-digit',
      })}`
    : 'No time set';
  return reminder.repeatRule ? `${day} · ${describeRepeat(reminder.repeatRule)}` : day;
}
