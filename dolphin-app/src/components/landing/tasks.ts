import type { ToolStep } from '@/lib/chat/types';

export interface FinishedTask {
  id: string;
  label: string;
  /** Language shown next to the task label. */
  language: string;
  question: string;
  /** How long Dolphin took for it. */
  seconds: number;
  steps: Pick<ToolStep, 'tool' | 'subject'>[];
  answer: string;
}

/**
 * Curated showcase tasks highlighting cross-app workflows, memory, reminders, and multilingual use
 * across India's most spoken languages mixed with English so every visitor can follow along.
 */
export const FINISHED_TASKS: FinishedTask[] = [
  {
    id: 'insurance',
    label: 'File a health claim',
    language: 'Hinglish',
    question:
      'Papa ke hospital bills aur insurance policy Drive mein hain. Claim summary Doc banao aur TPA ko email draft kar do.',
    seconds: 18,
    steps: [
      { tool: 'drive_find_file', subject: 'hospital bills insurance' },
      { tool: 'docs_create_document_markdown', subject: 'Health Claim Summary' },
      { tool: 'draft_mail', subject: null },
    ],
    answer: `Teenon bills check karke **Health Claim Summary** Doc Drive mein bana diya — total **₹48,250** (hospital ₹39,400, pharmacy ₹5,650, diagnostics ₹3,200). Policy ke hisaab se room rent covered hai.

TPA (\`claims@mediassist.in\`) ke liye email draft saved hai, bheja nahi hai:

> Please find attached the reimbursement claim summary and bills for policy **#MA-44821** totalling **₹48,250**. Kindly share the acknowledgement number and confirm if any document is missing.

Ek check: **discharge summary** par hospital stamp missing hai — bhejne se pehle add kar lena.`,
  },
  {
    id: 'invoices',
    label: 'Chase unpaid invoices',
    language: 'Bengali + English',
    question:
      'Amar last month-er client invoices Gmail e khojo. Jeta unpaid ache, Calendar e follow-up ar reminder set kore dao.',
    seconds: 14,
    steps: [
      { tool: 'search_mail', subject: 'invoice unpaid' },
      { tool: 'read_mail', subject: null },
      { tool: 'create_event', subject: 'Follow up: Kaveri Studio invoice' },
      { tool: 'update_reminder', subject: null },
    ],
    answer: `Last month-er 3 te invoice peyechi — 2 to ekhono unpaid:

| Client | Amount | Status |
|---|---|---|
| Kaveri Studio | ₹28,000 | 12 days overdue |
| Northwind Labs | ₹15,500 | 4 days overdue |
| Brightleaf Co. | ₹22,000 | Paid |

Mon, 10 AM e du-to client-er jonno **Calendar follow-up** ar **reminder** set kore diyechi.`,
  },
  {
    id: 'notice',
    label: 'Decode a society notice',
    language: 'Telugu + English',
    question:
      'Drive lo unna AGM notice PDF read chesi, important deadlines and penalties Calendar lo add cheyandi.',
    seconds: 16,
    steps: [
      { tool: 'drive_find_file', subject: 'AGM notice' },
      { tool: 'search_memory', subject: 'flat Block B' },
      { tool: 'create_event', subject: 'Sinking fund deadline' },
    ],
    answer: `6-page notice read chesanu. Mee remembered flat **B-402** kosam important points:

- **10 Jan** — New parking sticker submit cheyali, lekapothe **₹1,000 fine**.
- **15 Jan** — Sinking fund **₹6,500** pay cheyali (late fee **₹2,500**).
- **24 Jan** — AGM voting **11:00 AM**, clubhouse.

Moodu dates **Calendar** lo add chesanu. Water meter replacement already Block B lo done — action avasaram ledu.`,
  },
  {
    id: 'weekly',
    label: 'Write a weekly update',
    language: 'English',
    question:
      'Check merged PRs in my payments-api repo this week and draft a short Friday update email for my co-founder. Skip dependency bumps.',
    seconds: 15,
    steps: [
      { tool: 'github_get_repository', subject: 'payments-api' },
      { tool: 'github_list_pull_requests', subject: 'payments-api' },
      { tool: 'draft_mail', subject: null },
    ],
    answer: `Checked 6 merged PRs in **payments-api**, skipped 2 dependency bumps, and saved a Gmail draft for Rohan:

> **Shipped this week**
> - **UPI retry fix (#142):** Retries timed-out callbacks automatically, cutting failed checkouts.
> - **Webhook alerts (#145):** Pings Slack if delivery stays delayed past 2 minutes.
> - **Refund CSV export (#148):** Finance can pull daily settlements without SQL.
>
> Next week: Razorpay webhook deduping.`,
  },
];
