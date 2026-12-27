import type { ReactNode } from 'react';

import { APP_LOGOS } from '@/components/landing/app-logo';
import { DotScene } from '@/components/landing/dot-scene';
import { Fleet, Lighthouse, Memory, Papers } from '@/components/landing/plates';
import { SectionHeading } from '@/components/landing/section-heading';

const PLATE = 'h-[220px] sm:h-[260px]';
/** Where each star is in Dolphin, as shares of its length from the middle, and on which side its words are. */
const FACTS = [
  { star: '-0.3 0.02', text: 'Moved in October', className: '-translate-x-[92%] -translate-y-[185%]' },
  { star: '0.02 -0.13', text: 'Vegetarian', className: '-translate-x-1/2 -translate-y-[200%]' },
  { star: '0.34 -0.01', text: 'Papa can’t walk far', className: '-translate-x-1/2 translate-y-5' },
];

const THINGS: { title: string; text: string; picture: ReactNode }[] = [
  {
    title: 'Your apps',
    text: 'It works in Gmail, Calendar, Drive, Docs, Sheets, GitHub and LinkedIn. Connect only the ones you want.',
    picture: (
      <DotScene scene={Fleet} stillAt={1} className={PLATE}>
        {Object.entries(APP_LOGOS).map(([app, Logo]) => (
          <span
            key={app}
            data-cargo
            data-app={app}
            className="absolute left-0 top-0 flex size-10 origin-bottom items-center justify-center rounded-xl border border-border bg-card shadow-thumb sm:size-12">
            <Logo />
          </span>
        ))}
      </DotScene>
    ),
  },
  {
    title: 'Your photos and files',
    text: 'Photos, scans, PDFs, Word, Excel and PowerPoint. Send the bill, and ask what it says.',
    picture: <DotScene scene={Papers} stillAt={5} className={PLATE} />,
  },
  {
    title: 'What you told it before',
    text: 'It remembers facts and rules, from the chat and from calls. You can read them all, and delete any.',
    picture: (
      <DotScene scene={Memory} stillAt={4} className={PLATE}>
        {FACTS.map(({ star, text, className }) => (
          <span
            key={text}
            data-star={star}
            className={`absolute whitespace-nowrap text-[13px]/[20px] font-medium sm:text-[14px] ${className}`}>
            {text}
          </span>
        ))}
      </DotScene>
    ),
  },
  {
    title: 'What comes later',
    text: 'It reminds you once, on a repeat, or the next time that a topic comes up.',
    picture: (
      <DotScene scene={Lighthouse} stillAt={4.9} className={PLATE}>
        <span data-lit className="absolute left-0 top-[25px] text-[14px]/[20px] sm:left-[6%]">
          <span className="block font-medium">Pay the rent</span>
          1st of every month
        </span>
      </DotScene>
    ),
  },
];

export function WhatItHas() {
  return (
    <section id="with" className="mx-auto w-full max-w-6xl scroll-mt-28 px-5 pb-24 lg:pb-36">
      <SectionHeading lines={['It works with', 'what you have.']} />
      <ul className="mt-12 grid grid-cols-1 border-t border-border sm:mt-16 md:grid-cols-2">
        {THINGS.map(({ title, text, picture }) => (
          <li
            key={title}
            className="overflow-clip border-b border-border pb-10 pt-6 md:pb-14 md:pt-8 md:odd:border-r md:odd:pr-10 md:even:pl-10 lg:md:odd:pr-14 lg:md:even:pl-14">
            {picture}
            <div className="reveal mt-6">
              <h3 className="text-[22px]/[28px] font-medium tracking-[-0.02em]">{title}</h3>
              <p className="mt-2 max-w-[26rem] text-pretty text-soft-foreground">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
