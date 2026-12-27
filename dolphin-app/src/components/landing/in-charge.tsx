import { MoonPhase } from '@/components/landing/moon-phase';
import { SectionHeading } from '@/components/landing/section-heading';

/** `free` is how much Dolphin decides by itself. */
const RULES = [
  { title: 'On its own', text: 'It looks things up, makes plans and writes drafts.', free: 1 },
  {
    title: 'When you approve',
    text: 'It shows you the email, event or post first, and does it when you say yes. You can always approve what you trust it with.',
    free: 0.5,
  },
  { title: 'Never', text: 'It does not pay, buy, or type in your passwords.', free: 0 },
];

export function InCharge() {
  return (
    <section className="mx-auto w-full max-w-6xl px-5 pb-24 lg:pb-36">
      <SectionHeading lines={['It acts for you.', 'Only when you approve.']} />
      <dl className="mt-12 border-t border-border sm:mt-16">
        {RULES.map(({ title, text, free }) => (
          <div
            key={title}
            className="reveal grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-6 gap-y-1 border-b border-border py-7 sm:grid-cols-[5rem_minmax(0,4fr)_minmax(0,6fr)] sm:gap-x-10 sm:py-9">
            <MoonPhase lit={free} className="row-span-2 size-14 sm:row-span-1 sm:size-20" />
            <dt className="text-[22px]/[28px] font-medium tracking-[-0.02em] sm:text-[28px]/[34px]">{title}</dt>
            <dd className="max-w-[30rem] text-pretty text-soft-foreground sm:text-[18px]/[28px]">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
