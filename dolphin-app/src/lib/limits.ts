import type { Message } from '@/lib/message';

/** What one user can use up, as the server names it. */
export type LimitKind =
  | 'replies'
  | 'callSeconds'
  | 'files'
  | 'fileBytes'
  | 'scannedPages'
  | 'web'
  | 'work'
  | 'appCalls'
  | 'cost'
  | 'storage';

export interface Limit {
  kind: LimitKind;
  most: number | null;
  used: number | null;
  /** Null when waiting does not help. */
  resetsAt: string | null;
}

/** On the clock of this device. For everyone the day begins at midnight in India. */
export function resetTime(resetsAt: string): string {
  return new Date(resetsAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** `said` is what the server says about it, for a kind that this version does not know. */
export function wordsFor({ kind, most, resetsAt }: Limit, said: string): Message {
  const time = resetsAt ? `at ${resetTime(resetsAt)}` : 'tomorrow';
  switch (kind) {
    case 'replies':
      return {
        title: 'That is all for today',
        advice: `You have sent ${most} messages. You can write again ${time}. Your message is kept here.`,
      };
    case 'cost':
      return {
        title: 'Dolphin has done a lot for you today',
        advice: `It can go on ${time}. Your message is kept here.`,
      };
    case 'callSeconds':
      return {
        title: 'That was all the talking for today',
        advice: `You can call again ${time}. The chat is always open.`,
      };
    case 'files':
      return {
        title: 'That is enough files for today',
        advice: `You have sent ${most}. You can send more ${time}.`,
      };
    case 'fileBytes':
      return {
        title: 'These files are too much for today',
        advice: `You can send up to ${most} MB in a day. Try a smaller one, or go on ${time}.`,
      };
    case 'storage':
      return {
        title: 'Your files are full',
        advice: `You have used all of your ${most} MB. Delete old files under Settings.`,
      };
    default:
      return { title: 'That is all for today', advice: said };
  }
}

/** Dolphin rests, for everybody. `reason` is what we want users to read about it. */
export function wordsForPause(reason: string | null, resetsAt: string | null): Message {
  const back = resetsAt ? `It will be back at ${resetTime(resetsAt)}.` : 'It will be back soon.';
  return { title: 'Dolphin is taking a break', advice: reason ?? `${back} Nothing is lost.` };
}
