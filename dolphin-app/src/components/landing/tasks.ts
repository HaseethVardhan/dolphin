import type { ToolStep } from '@/lib/chat/types';

export interface FinishedTask {
  id: string;
  label: string;
  /** What it was asked and answered in. */
  language: string;
  question: string;
  /** How long Dolphin took for it. */
  seconds: number;
  steps: Pick<ToolStep, 'tool' | 'subject'>[];
  answer: string;
}

/**
 * What Dolphin did and wrote when it was given these tasks on 26 December 2026. The replies are only
 * cut shorter. To change one, run the task again: nothing here is made up.
 */
export const FINISHED_TASKS: FinishedTask[] = [
  {
    id: 'deposit',
    label: 'Get a deposit back',
    language: 'English',
    question:
      'My landlord in Pune won’t return my deposit, two months after I moved out. Find out what the rules say and write him a firm but polite message.',
    seconds: 8,
    steps: [
      { tool: 'searchWeb', subject: 'Pune landlord tenant security deposit return rules…' },
    ],
    answer: `The Maharashtra Rent Control Act does **not** set a fixed deadline for returning a deposit. Your agreement usually decides it. Any deduction must be itemised and backed by evidence, and normal wear and tear cannot be deducted. [Advocate in Pune](https://advocateinpune.in/landlord-refusing-to-return-security-deposit-in-pune-legal-remedies-for-tenants)

> It has now been over two months since I returned possession. I request you to either return the full deposit by [date], or provide a written, itemised account of any deductions, along with supporting bills.
>
> I value our past relationship and hope we can resolve this promptly.`,
  },
  {
    id: 'jaipur',
    label: 'Plan a family trip',
    language: 'Hinglish',
    question: 'Mummy papa ke liye Jaipur ka 3 din ka plan banao. Woh zyada chal nahi sakte.',
    seconds: 13,
    steps: [
      { tool: 'searchWeb', subject: 'Jaipur tourist places suitable for elderly less walking…' },
    ],
    answer: `Mummy papa ke liye low-walking plan:

- **Day 1, Old City.** Subah City Palace, yahan wheelchair aur golf cart milta hai. [City Palace](https://citypalace.org/visit) Phir Jantar Mantar, bilkul bagal mein.
- **Day 2, Amer Road.** Jal Mahal par flat lakeside walk. Amer Fort tak jeep le lo, steep chadhai bach jaati hai.
- **Day 3, aakhri din.** Nahargarh Fort car se upar jao, bas view lo.

Har din 12:30 se 3:30 lunch aur rest. Subah thand hoti hai, shawl rakho.`,
  },
  {
    id: 'cooking',
    label: 'Compare two costs',
    language: 'English',
    question:
      'Induction or gas for a family of four in Pune? Compare the monthly cost in a table and tell me which to pick.',
    seconds: 19,
    steps: [
      { tool: 'searchWeb', subject: 'LPG gas cylinder price Pune December 2026 domestic cooking' },
      { tool: 'searchWeb', subject: 'induction cooking monthly electricity cost family of four…' },
    ],
    answer: `| | LPG gas | Induction |
|---|---|---|
| Monthly use | 1 cylinder | ~135 units |
| Monthly cost | ~₹945 | ~₹1,200 |
| Upfront | Deposit, if new | ~₹7,000 |

Pick LPG if you want the lower monthly bill. In Pune it is ₹945 a cylinder as of mid-December 2026. [NDTV](https://www.ndtv.com/lpg-price/lpg-price-in-pune-city)

Go induction only if you already have the cookware and value the convenience.`,
  },
  {
    id: 'excel',
    label: 'Learn a new skill',
    language: 'English',
    question:
      'Find free courses to learn Excel properly and turn them into a two-week plan, 45 minutes a day.',
    seconds: 16,
    steps: [
      { tool: 'searchWeb', subject: 'best free comprehensive Excel courses for beginners to…' },
      { tool: 'searchWeb', subject: 'Excelversity free Excel course lessons 6 7 8 9 10 11 12' },
    ],
    answer: `[Excelversity](https://excelversity.com/excel/) is free, with 26 step-by-step lessons and quizzes.

- **Days 1 to 3.** Data entry, formulas, cell references, functions
- **Days 4 to 6.** Formatting, sorting and filtering, data validation
- **Day 7.** Review, and build a simple budget
- **Days 8 to 10.** Charts, PivotTables, lookups, COUNTIFS
- **Days 11 to 13.** Dates, dynamic arrays, Power Query
- **Day 14.** What-if analysis and a final mini-project`,
  },
];
