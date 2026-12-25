import { ButtonLink } from '@/components/landing/button-link';
import { Painting } from '@/components/landing/painting';
import { SampleChat } from '@/components/landing/sample-chat';
import { useStart } from '@/components/landing/use-start';

/** A request on its way: three leaps out of the water, and the last one lands at the answer. */
function Leaps() {
  return (
    <svg
      aria-hidden="true"
      className="leaps pointer-events-none absolute bottom-[12%] left-14 right-[496px] hidden h-[120px] w-[calc(100%-552px)] text-white lg:block"
      fill="none"
      preserveAspectRatio="xMaxYMax meet"
      viewBox="0 0 640 120">
      <g stroke="currentColor" strokeLinecap="round" strokeWidth={2}>
        <path d="M22 112C40 84 86 80 108 110" pathLength={1} strokeOpacity={0.55} />
        <path d="M168 112C194 58 272 52 306 110" pathLength={1} strokeOpacity={0.75} />
        <path d="M368 112C410 14 548 -4 632 66" pathLength={1} strokeOpacity={0.95} />
      </g>
      <circle cx="632" cy="66" r="5" fill="currentColor" style={{ transformOrigin: '632px 66px' }} />
    </svg>
  );
}

export function Hero() {
  const { href, label } = useStart();

  return (
    <section className="p-2 sm:p-3">
      <div className="relative isolate overflow-clip rounded-[22px] sm:rounded-[28px]">
        <div aria-hidden="true" className="settle absolute inset-0 -z-10">
          <div className="drift absolute inset-0">
            <Painting
              name="pourville"
              isFirst
              sizes="(max-width: 640px) 1100px, 110vw"
              className="object-[31%_40%] sm:object-[45%_40%] lg:object-[50%_38%]"
            />
          </div>
          <div className="hero-shade absolute inset-0" />
          <div className="absolute inset-0 dark:bg-black/25" />
        </div>

        <div className="relative mx-auto grid max-w-[1320px] items-center gap-12 px-5 pb-8 pt-32 sm:px-10 sm:pb-12 sm:pt-40 lg:min-h-[min(calc(100svh-24px),900px)] lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-16 lg:px-14 lg:pb-14 lg:pt-28">
          <Leaps />
          <div className="max-w-[620px] lg:pb-32">
            <h1 className="text-[clamp(2.6rem,5.4vw,4.75rem)]/[1.03] font-medium tracking-[-0.045em] text-white">
              <span className="enter block text-white/85 [--delay:60ms]">
                Half Hindi, half&nbsp;English?
              </span>
              <span className="enter block [--delay:140ms]">Dolphin gets it.</span>
            </h1>
            <p className="enter mt-5 max-w-[30rem] text-[18px]/[28px] text-white [--delay:220ms]">
              One assistant for everyday life and work. Ask in the words you already use, and watch
              each step it takes.
            </p>
            <div className="enter mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 [--delay:300ms]">
              <ButtonLink href={href} variant="light" size="lg" hasArrow>
                {label}
              </ButtonLink>
              <a
                href="#steps"
                className="rounded-sm font-medium text-white underline decoration-white/50 underline-offset-[6px] transition-colors duration-150 hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                See how it works
              </a>
            </div>
          </div>
          <div className="enter-card relative w-full max-w-[520px] lg:max-w-none">
            <SampleChat />
          </div>
        </div>
      </div>
    </section>
  );
}
