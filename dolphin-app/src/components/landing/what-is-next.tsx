import { Icon } from '@/components/ui/icon';

const TODAY = [
  'Writes notes, messages and emails for you to send',
  'Plans your day, your week or your studies',
  'Translates, and tells you how to say it',
  'Explains things in plain words',
  'Knows the time and date anywhere',
];

/** The build order in the product specification. */
const NEXT = [
  'Talk instead of typing',
  'Remember what you tell it',
  'Reminders and tasks',
  'Your calendar',
  'Your email',
  'Notifications',
  'Web search',
  'Contacts',
  'Notes and files',
  'Places',
  'Calls and messages',
];

export function WhatIsNext() {
  return (
    <section id="next" className="mx-auto w-full max-w-6xl scroll-mt-24 px-5 py-20 sm:py-28">
      <h2 className="reveal max-w-2xl text-[32px]/[36px] font-medium tracking-[-0.035em] sm:text-[44px]/[48px]">
        <span className="text-muted-foreground">Dolphin tells you when it can’t do something.</span>{' '}
        So here is the full list.
      </h2>
      <div className="mt-12 grid gap-14 sm:mt-16 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-20">
        <div className="reveal self-start lg:sticky lg:top-28">
          <h3 className="text-[14px] font-medium">It can do this today</h3>
          <ul className="mt-4 border-t border-border">
            {TODAY.map((item) => (
              <li
                key={item}
                className="flex items-start gap-4 border-b border-border py-5 text-[19px]/[27px] font-medium tracking-[-0.015em]">
                <span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary">
                  <Icon name="check" size={12} className="text-primary-foreground" />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
        <div className="reveal">
          <h3 className="text-[14px] font-medium">Not yet. We are building these in order</h3>
          <ol className="mt-4 border-t border-border text-soft-foreground">
            {NEXT.map((item, index) => (
              <li key={item} className="flex gap-4 border-b border-border py-[9px]">
                <span className="w-5 text-right tabular-nums">{index + 1}</span>
                {item}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
