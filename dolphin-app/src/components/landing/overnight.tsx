import { type CSSProperties, useEffect, useRef, useState } from 'react';

import { clearnessAt, Nightfall } from '@/components/landing/nightfall';
import { useScene } from '@/components/landing/use-scene';

const STEPS = [
  {
    when: '11:40 pm',
    title: 'Hand it over',
    text: 'Type it, say it on a call, or send a photo of it.',
    until: 0.32,
  },
  {
    when: '11:41 pm',
    title: 'Let go',
    text: 'Dolphin splits a big task into parts and works on them side by side. Your phone can be off.',
    until: 0.8,
  },
  {
    when: '7:00 am',
    title: 'Get it back',
    text: 'One answer is waiting in your chat, with links to the pages it read.',
    until: 1,
  },
];
/** In the middle of the night. Shown to everyone who wants less motion. */
const STILL_PROGRESS = 0.6;
/** The scene follows the scroll this softly, so that it glides to a stop. The page itself scrolls as ever. */
const GLIDE_MS = 120;
const LONGEST_STEP_MS = 50;
/** How high the steps stand in the picture. */
const STEPS_AT = 0.88;

/** How long work goes on by itself, told by one night at sea that passes with the scroll. */
export function Overnight() {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [step, setStep] = useState(0);
  const runningRef = useScene(canvasRef, Nightfall, { stillAt: 2 });

  useEffect(() => {
    const section = sectionRef.current;
    const page = section?.closest('.landing');
    if (!section || !page) return;
    const isWide = window.matchMedia('(min-width: 48rem)');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

    let progress = -1;
    let request = 0;
    let last = 0;

    /** Where the scroll is, and whether anyone can see the scene. */
    function look() {
      const { top, bottom, height } = section!.getBoundingClientRect();
      const way = Math.max(1, height - page!.clientHeight);
      return {
        target: calm.matches ? STILL_PROGRESS : Math.max(0, Math.min(1, -top / way)),
        isSeen: bottom > 0 && top < page!.clientHeight,
      };
    }
    function show(next: number) {
      progress = next;
      const running = runningRef.current;
      if (running) {
        running.scene.progress = progress;
        running.show();
      }
      STEPS.forEach(({ until }, index) => {
        const from = STEPS[index - 1]?.until ?? 0;
        const part = Math.max(0, Math.min(1, (progress - from) / (until - from)));
        const x = isWide.matches ? (index + 0.5) / STEPS.length : 0.4;
        stageRef.current?.style.setProperty(`--part-${index}`, part.toFixed(3));
        // Nobody can read small words through the dots, so they go while night or day passes.
        stageRef.current?.style.setProperty(`--clear-${index}`, clearnessAt(x, STEPS_AT, progress).toFixed(3));
      });
      setStep(STEPS.findIndex(({ until }) => progress <= until));
    }
    function glide(now: number) {
      const { target, isSeen } = look();
      const rest = target - progress;
      const isThere = !isSeen || calm.matches || Math.abs(rest) < 0.0005;
      const share = 1 - Math.exp(-Math.min(now - last, LONGEST_STEP_MS) / GLIDE_MS);
      last = now;
      show(isThere ? target : progress + rest * share);
      request = isThere ? 0 : requestAnimationFrame(glide);
    }
    function follow() {
      if (request) return;
      last = performance.now();
      request = requestAnimationFrame(glide);
    }

    show(look().target);
    page.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('resize', follow);
    calm.addEventListener('change', follow);
    return () => {
      cancelAnimationFrame(request);
      page.removeEventListener('scroll', follow);
      window.removeEventListener('resize', follow);
      calm.removeEventListener('change', follow);
    };
  }, [runningRef]);

  return (
    <section ref={sectionRef} id="how" className="overnight">
      <div ref={stageRef} className="overnight-stage isolate overflow-clip bg-background">
        <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 -z-10 size-full" />
        {/* These words take the opposite of whatever is behind them, dot by dot. */}
        <div className="through-night mx-auto flex h-full w-full max-w-6xl flex-col justify-between px-5 pb-9 pt-28 sm:pb-12 sm:pt-32">
          <h2 className="text-[clamp(2.375rem,4.6vw,4rem)]/[1.05]">
            <span className="block">Go to bed.</span>
            <span className="block">It keeps working.</span>
          </h2>
          <ol data-under-sea className="overnight-steps grid gap-x-10">
            {STEPS.map(({ when, title, text }, index) => (
              <li
                key={when}
                data-active={index === step}
                style={{ '--part': `var(--part-${index}, 0)`, '--clear': `var(--clear-${index}, 1)` } as CSSProperties}>
                <span aria-hidden="true" className="overnight-line block h-px" />
                <p className="mt-4 text-[14px]/[20px] tabular-nums">{when}</p>
                <h3 className="mt-1 text-[19px]/[27px] font-medium tracking-[-0.015em]">{title}</h3>
                <p className="mt-1 max-w-[21rem] text-pretty">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
