import { useState } from 'react';
import { ScopedTheme } from 'uniwind';

import { ResultCardView } from '@/components/chat/result-card';
import { Painting } from '@/components/landing/painting';
import type { ResultCard } from '@/lib/chat/types';

const DRAFT: ResultCard = {
  kind: 'email',
  to: 'rohan@example.com',
  from: 'you@example.com',
  body: 'Hi Rohan, Friday works for me. See you then!',
  status: 'pending',
};

const RULES = [
  { title: 'On its own', text: 'Looks things up and writes drafts.' },
  { title: 'Asks every time', text: 'Sends a message, shares a file or deletes anything.' },
  { title: 'Never', text: 'Pays, buys, or types in your passwords.' },
];

export function AsksFirst() {
  const [card, setCard] = useState(DRAFT);

  return (
    <section className="px-2 py-10 sm:px-3 sm:py-16">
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
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-16 sm:px-10 sm:py-24 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-center lg:gap-20 xl:px-5">
            <div className="reveal">
              <h2 className="max-w-lg text-[32px]/[36px] font-medium tracking-[-0.035em] sm:text-[44px]/[48px]">
                When it can act for you, it will ask first.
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
            <div className="reveal">
              <ResultCardView card={card} onChange={setCard} />
              <p className="mt-4 text-[14px]/[20px] text-[#d6d3ca]">
                A preview of how approval will look. Dolphin cannot send email yet.
              </p>
            </div>
          </div>
        </div>
      </ScopedTheme>
    </section>
  );
}
