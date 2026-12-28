import type { MemoryItem, ReminderInfo } from '@/lib/memory/api';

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

export function isOpen({ status }: ReminderInfo): boolean {
  // One that waits for an approval is from a server of before.
  return status === 'pending' || status === 'waiting_approval';
}

/**
 * When a reminder comes, in a line: "Tomorrow, 09:00 · Repeats every day". For one that is over, when that was:
 * "Was due 3 Dec, 09:00".
 */
export function describeWhen(
  { reminder, data }: Pick<MemoryItem, 'reminder' | 'data'>,
  now = new Date(),
): string {
  if (!reminder) return '';
  const { triggerType, dueAt, repeatRule, status } = reminder;
  if (triggerType === 'topic') {
    return `When ${typeof data.trigger === 'string' ? data.trigger : 'its topic'} comes up`;
  }
  if (!dueAt) return 'No time set';
  const day = describeDay(new Date(dueAt), now);
  if (status === 'cancelled') return `Was planned for ${inSentence(day)}`;
  if (status === 'done') return `Was due ${inSentence(day)}`;
  return repeatRule ? `${day} · ${describeRepeat(repeatRule)}` : day;
}

function describeDay(due: Date, now: Date): string {
  const time = due.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  // Whole days between the two, also when the clocks change on one of them.
  const midnight = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = (midnight(due) - midnight(now)) / (24 * 60 * 60_000);
  const word = { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' }[days];
  if (word) return `${word}, ${time}`;
  const isThisYear = due.getFullYear() === now.getFullYear();
  const date = due.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(!isThisYear && { year: 'numeric' }),
  });
  return `${date}, ${time}`;
}

function inSentence(day: string): string {
  return day.replace(/^(?:Yesterday|Today|Tomorrow)/, (word) => word.toLowerCase());
}
