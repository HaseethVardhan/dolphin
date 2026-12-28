import type { FinishedTask } from '@/components/landing/tasks';
import type { ApprovalCard } from '@/lib/chat/types';

export type AppName = 'Gmail' | 'Calendar' | 'Drive' | 'Docs' | 'Sheets' | 'GitHub' | 'LinkedIn';

/** What Dolphin made, in a form that shows what kind of thing it is. */
export type Result =
  | { kind: 'mail'; to: string; text: string }
  | { kind: 'event'; day: string; month: string; title: string; note: string }
  | { kind: 'sheet'; title: string; rows: [name: string, amount: string][]; total: string }
  | { kind: 'post'; text: string }
  | { kind: 'pull'; number: number; title: string; branch: string };

export interface Example extends Pick<FinishedTask, 'question' | 'steps' | 'answer'> {
  /** The app that the work ends up in. */
  app: AppName;
  /** What Dolphin asks before its last step, in the words of `cards.ts` on the server. */
  card: Pick<ApprovalCard, 'title' | 'details' | 'text'>;
  result: Result;
}

/**
 * Tasks in the user's own apps. Dolphin did them on 27 December 2026 in pretend accounts, with
 * `npm run eval:examples` in `server`. The names in them are ours. What it did, said and made is its own, and
 * only cut shorter. To change one, run it again: nothing here is made up.
 */
export const EXAMPLES: Example[] = [
  {
    app: 'Gmail',
    question: 'Meera asked about lunch on Saturday. If I’m free, tell her yes.',
    steps: [
      { tool: 'search_mail', subject: 'Meera' },
      { tool: 'check_availability', subject: null },
      { tool: 'reply_mail', subject: null },
    ],
    card: {
      title: 'Send this reply?',
      details: [{ label: 'To', value: 'Meera Nair' }],
      text: 'Hi Meera! Yes, I’m free for lunch on Saturday, 2 January at 1 PM. Looking forward to it.',
    },
    answer: 'I replied to Meera saying yes.',
    result: {
      kind: 'mail',
      to: 'Meera',
      text: 'Hi Meera! Yes, I’m free for lunch on Saturday, 2 January at 1 PM. Looking forward to it.',
    },
  },
  {
    app: 'Calendar',
    question: 'Put my electricity bill in my calendar, on the day it’s due.',
    steps: [
      { tool: 'search_mail', subject: 'electricity bill' },
      { tool: 'create_event', subject: 'Electricity Bill Due' },
    ],
    card: {
      title: 'Add this event?',
      details: [
        { label: 'Event', value: 'Electricity Bill Due' },
        { label: 'When', value: 'Mon, 4 Jan 2027, all day' },
      ],
      text: null,
    },
    answer: 'Done — I created an event called **Electricity Bill Due** on **4 January 2027**.',
    result: { kind: 'event', day: '4', month: 'Jan', title: 'Electricity Bill Due', note: 'Rs 1,840, City Power' },
  },
  {
    app: 'Sheets',
    question: 'Make a sheet of my unpaid bills from my mail, with the total.',
    steps: [
      { tool: 'search_mail', subject: 'bill' },
      { tool: 'read_mail', subject: null },
      { tool: 'sheets_create_spreadsheet', subject: 'Unpaid Bills' },
    ],
    card: {
      title: 'Create this spreadsheet?',
      details: [{ label: 'Spreadsheet', value: 'Unpaid Bills' }],
      text: null,
    },
    answer: 'Done. I made a sheet called **Unpaid Bills** from your recent mail.',
    result: {
      kind: 'sheet',
      title: 'Unpaid Bills',
      rows: [
        ['Electricity', '1,840'],
        ['Broadband', '1,062'],
        ['Maintenance', '3,500'],
      ],
      total: '6,402',
    },
  },
  {
    app: 'LinkedIn',
    question: 'Post on LinkedIn about our first week, from my launch notes.',
    steps: [
      { tool: 'drive_find_file', subject: 'launch notes' },
      { tool: 'docs_get_document_plaintext', subject: null },
      { tool: 'linkedin_create_post', subject: null },
    ],
    card: {
      title: 'Publish this post?',
      details: [{ label: 'Seen by', value: 'Anyone' }],
      text: 'In just 7 days, we delivered 212 boxes through 14 home cooks.',
    },
    answer: 'I posted on LinkedIn from your Launch notes.',
    result: {
      kind: 'post',
      text: 'In just 7 days, we delivered 212 boxes through 14 home cooks.',
    },
  },
  {
    app: 'GitHub',
    question: 'Open a pull request for my fix-login branch in tiffin-circle.',
    steps: [
      { tool: 'github_get_repository', subject: 'tiffin-circle' },
      { tool: 'github_create_pull_request', subject: 'Fix login' },
    ],
    card: {
      title: 'Open this pull request?',
      details: [
        { label: 'Repository', value: 'asharao/tiffin-circle' },
        { label: 'Branches', value: 'fix-login into main' },
      ],
      text: null,
    },
    answer: 'Done. I opened pull request #8 — “Fix login”.',
    result: { kind: 'pull', number: 8, title: 'Fix login', branch: 'fix-login' },
  },
];
