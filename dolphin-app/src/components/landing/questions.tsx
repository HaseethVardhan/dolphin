import { SectionHeading } from '@/components/landing/section-heading';
import { Icon } from '@/components/ui/icon';

const QUESTIONS = [
  {
    question: 'What can I hand over today?',
    answer:
      'Anything that takes looking up, thinking through or writing: research, comparisons, plans, letters, translations, explanations and code. It also reads the photos and files you send it, reminds you, and works in Gmail, Calendar, Drive, Docs, Sheets, GitHub and LinkedIn once you connect them.',
  },
  {
    question: 'What can it not do yet?',
    answer:
      'It cannot use your contacts, notes, SMS or WhatsApp, and it cannot pay for anything. On a call it looks into your apps, and what it wants to change it shows you first. For bigger edits it sends you to the chat.',
  },
  {
    question: 'Which languages can I use?',
    answer:
      'Hindi, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia and English, on a call and in the chat. Dolphin answers in the language and script you use. Write Hindi in English letters and it does too.',
  },
  {
    question: 'What happens to the task I type here?',
    answer:
      'It stays in your browser until you sign in. Then it waits in your message box, and nothing is sent until you press send.',
  },
  {
    question: 'Are my chats saved?',
    answer:
      'Yes. You have one chat with Dolphin, saved to your account, so it is there when you come back or sign in on another device. You can delete all of it in Settings. To answer you, recent messages are sent to the AI model that writes the reply. When it searches the web, the search words go to a search service.',
  },
  {
    question: 'Are the examples on this page real?',
    answer:
      'Yes. Dolphin did each of them on 26 and 27 December 2026, and we only cut its words shorter. The ones at the top were done in accounts that we made for testing, so nobody’s mail is shown.',
  },
  {
    question: 'Can it be wrong?',
    answer:
      'Yes. It is an AI, and it can make mistakes, so check anything that matters. You can always ask it to try again.',
  },
];

export function Questions() {
  return (
    <section
      id="questions"
      className="mx-auto grid w-full max-w-6xl grid-cols-1 scroll-mt-28 gap-x-20 gap-y-10 px-5 pb-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:pb-36">
      <SectionHeading lines={['Good to know.']} />
      <div className="reveal border-t border-border">
        {QUESTIONS.map(({ question, answer }) => (
          <details key={question} name="questions" className="answer border-b border-border">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-sm py-5 text-[19px]/[27px] font-medium tracking-[-0.015em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground">
              {question}
              <span className="turn shrink-0">
                <Icon name="plus" className="text-soft-foreground" />
              </span>
            </summary>
            <p className="max-w-xl pb-6 text-soft-foreground">{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
