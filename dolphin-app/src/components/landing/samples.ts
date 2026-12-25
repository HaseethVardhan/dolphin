export interface Sample {
  id: string;
  label: string;
  question: string;
  usesClock?: boolean;
  answer: () => string;
}

function timeInLondon(): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Europe/London',
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
  })
    .format(new Date())
    .replace(/\s?([ap])m$/i, (_, half: string) => ` ${half.toUpperCase()}M`);
}

/** Each one is something Dolphin does today, or says that it cannot do yet. */
export const SAMPLES: Sample[] = [
  {
    id: 'time',
    label: 'London time',
    question: 'London mein abhi kya time hai?',
    usesClock: true,
    answer: () => `London mein abhi **${timeInLondon()}** hai.`,
  },
  {
    id: 'note',
    label: 'A note to Rohan',
    question: 'Rohan ko likh do ki Friday works for me',
    answer: () => 'Yeh bhej sakte ho:\n\n> Hi Rohan, Friday works for me. See you then!',
  },
  {
    id: 'marathi',
    label: 'In Marathi',
    question: 'Say “see you tomorrow” in Marathi',
    answer: () => '**उद्या भेटू**\n\nYou say it “udya bhetu”.',
  },
  {
    id: 'plan',
    label: 'A study plan',
    question: 'Kal ke liye ek chhota study plan banao',
    answer: () =>
      '1. **8:00** Revision, 45 minute\n2. **9:00** Problems, ek ghanta\n3. **10:15** Break, phir ek mock test',
  },
  {
    id: 'email',
    label: 'Send an email',
    question: 'Ab yeh Rohan ko email kar do',
    answer: () =>
      'Email bhejna main abhi nahi kar sakta. Note taiyaar hai, aap ise copy karke bhej dijiye.',
  },
];
