import { ScopedTheme } from 'uniwind';

import { Painting } from '@/components/landing/painting';
import { Icon } from '@/components/ui/icon';

const TODAY = [
  'Remembers what you tell it',
  'Reminds you, once or every week',
  'Finds, writes and sends mail in your Gmail',
  'Keeps your Google Calendar',
  'Finds and edits your Drive files, Docs and Sheets',
  'Reads your photos and files',
  'Talks with you on a call',
];

const RULES = [
  { title: 'On its own', text: 'Looks things up, makes plans and writes drafts.' },
  { title: 'When you ask', text: 'Sends an email, changes your calendar or edits a file.' },
  { title: 'Never', text: 'Pays, buys, or types in your passwords.' },
];

/** The build order in the product specification. */
const NEXT = [
  'Notifications',
  'Contacts',
  'Notes',
  'Places',
  'SMS and WhatsApp',
];

export function WhatIsNext() {
  return (
    <section id="next" className="scroll-mt-4 px-2 sm:px-3">
      <ScopedTheme theme="dark">
        <div className="relative isolate overflow-clip rounded-[22px] text-[#eeece6] sm:rounded-[28px]">
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[#171614]">
            <div className="deep absolute inset-0">
              <Painting
                name="point-judith"
                sizes="(max-width: 640px) 1200px, 110vw"
                className="object-[58%_12%]"
              />
            </div>
            <div className="night-shade absolute inset-0" />
          </div>
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-10 sm:py-24 xl:px-5">
            <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-center lg:gap-20">
              <div className="reveal">
                <h2 className="max-w-lg text-[36px]/[40px] sm:text-[56px]/[60px]">
                  It acts for you. <span className="block">Only when you ask.</span>
                </h2>
                <dl className="mt-10 max-w-lg">
                  {RULES.map(({ title, text }) => (
                    <div
                      key={title}
                      className="grid gap-x-6 gap-y-1 border-t border-white/20 py-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
                      <dt className="font-medium">{title}</dt>
                      <dd className="text-[#d6d3ca]">{text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="reveal rounded-[20px] border border-border bg-card p-6 text-foreground">
                <h3 className="font-medium">Working today</h3>
                <ul className="mt-3">
                  {TODAY.map((item) => (
                    <li key={item} className="flex items-center gap-3 border-t border-border py-3 first:border-0 last:pb-0">
                      <Icon name="check" className="text-success" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="reveal mt-14 border-t border-white/20 pt-6 sm:mt-20">
              <h3 className="font-medium">We are building these, in this order</h3>
              <ol className="mt-4 flex flex-wrap gap-x-7 gap-y-2 text-[#d6d3ca]">
                {NEXT.map((item, index) => (
                  <li key={item} className="flex gap-2">
                    <span className="tabular-nums text-[#a9a69c]">{index + 1}</span>
                    {item}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </ScopedTheme>
    </section>
  );
}
