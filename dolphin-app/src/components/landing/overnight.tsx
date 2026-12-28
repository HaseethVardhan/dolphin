import { type CSSProperties, useEffect, useRef, useState } from 'react';

import { clearnessAt, Nightfall } from '@/components/landing/nightfall';
import { useScene } from '@/components/landing/use-scene';

/**
 * Longer work as it goes on: in parts, side by side, on the server. It reads the web and nothing else, so no app of the
 * user stands here.
 */
const OVERNIGHT_TASK = {
  prompt: '“Compare health insurance for my parents, both over 60.”',
  offLabel: 'Phone off · Still working',
  doneLabel: 'One answer, with links, waiting in your chat',
  parts: [
    { name: 'One part', action: 'Searching the web', from: 0.32, to: 0.56 },
    { name: 'Another', action: 'Reading the pages', from: 0.42, to: 0.68 },
    { name: 'And one more', action: 'Comparing', from: 0.52, to: 0.78 },
  ],
};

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

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const smoothstep = (from: number, to: number, value: number) => {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

function PhoneOffIcon({ className }: { className?: string }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}>
      <rect x="4.5" y="1.75" width="7" height="12.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.25 2.25 13.75 13.75" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      width={13}
      height={13}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}>
      <path d="m3.5 8.5 3 3 6-7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PhaseMark({ state }: { state: 'waiting' | 'running' | 'done' }) {
  if (state === 'done') {
    return (
      <span className="overnight-mark overnight-mark-done">
        <CheckIcon className="size-2.5" />
      </span>
    );
  }
  if (state === 'running') {
    return <span aria-hidden="true" className="overnight-mark overnight-mark-running overnight-pulse" />;
  }
  return <span aria-hidden="true" className="overnight-mark overnight-mark-waiting" />;
}

function phaseState(progress: number, from: number, to: number): 'waiting' | 'running' | 'done' {
  if (progress >= to) return 'done';
  if (progress >= from) return 'running';
  return 'waiting';
}

/** How long work goes on by itself, told by one night at sea that passes with the scroll. */
export function Overnight() {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [step, setStep] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const runningRef = useScene(canvasRef, Nightfall, { stillAt: 2 });

  useEffect(() => {
    const section = sectionRef.current;
    const page = section?.closest('.landing');
    if (!section || !page) return;
    const isWide = window.matchMedia('(min-width: 48rem)');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

    let progress = -1;
    let lastReported = -1;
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
      const stage = stageRef.current;
      const running = runningRef.current;
      if (running) {
        running.scene.progress = progress;
        running.show();
        const anchors = running.scene.getHelperAnchors();
        const stageRect = stage?.getBoundingClientRect();
        const width = stageRect?.width || 1;
        const height = stageRect?.height || 1;
        anchors.forEach((anchor, index) => {
          stage?.style.setProperty(`--hx-${index}`, `${Math.round(anchor.x)}px`);
          stage?.style.setProperty(`--hy-${index}`, `${Math.round(anchor.y)}px`);
          stage?.style.setProperty(
            `--hclear-${index}`,
            clearnessAt(anchor.x / width, anchor.y / height, progress).toFixed(3),
          );
        });
      }
      STEPS.forEach(({ until }, index) => {
        const from = STEPS[index - 1]?.until ?? 0;
        const part = clamp01((progress - from) / (until - from));
        const x = isWide.matches ? (index + 0.5) / STEPS.length : 0.4;
        stage?.style.setProperty(`--part-${index}`, part.toFixed(3));
        // Nobody can read small words through the dots, so they go while night or day passes.
        stage?.style.setProperty(`--clear-${index}`, clearnessAt(x, STEPS_AT, progress).toFixed(3));
      });
      stage?.style.setProperty('--clear-top', clearnessAt(isWide.matches ? 0.25 : 0.5, 0.34, progress).toFixed(3));
      // Smooth envelope for night-only floating dolphin pills (matches Nightfall.paintHelpers).
      const nightAlpha = smoothstep(0.38, 0.5, progress) * (1 - smoothstep(0.68, 0.76, progress));
      stage?.style.setProperty('--night-alpha', nightAlpha.toFixed(3));

      setStep(STEPS.findIndex(({ until }) => progress <= until));
      // Throttle React state updates slightly so scrolling stays silky 60fps.
      if (Math.abs(progress - lastReported) >= 0.004 || progress === 0 || progress === 1) {
        lastReported = progress;
        setScrollProgress(progress);
      }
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

  const completedCount = OVERNIGHT_TASK.parts.filter(({ to }) => scrollProgress >= to).length;
  const isNight = scrollProgress >= 0.3 && scrollProgress < 0.8;
  const isDone = scrollProgress >= 0.8;

  return (
    <section ref={sectionRef} id="how" className="overnight">
      <div ref={stageRef} className="overnight-stage isolate overflow-clip bg-background">
        <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 -z-10 size-full" />

        {/* These words take the opposite of whatever is behind them, dot by dot. */}
        <div className="through-night mx-auto flex h-full w-full max-w-6xl flex-col justify-between px-5 pb-[max(2.25rem,env(safe-area-inset-bottom))] pt-28 sm:pb-12 sm:pt-32">
          <div>
            <h2 className="text-[clamp(2.375rem,4.6vw,4rem)]/[1.05]">
              <span className="block">Go to bed.</span>
              <span className="block">It keeps working.</span>
            </h2>

            <div
              className="overnight-whisper mt-4 max-w-[30rem] text-[13px]/[20px] sm:mt-5 sm:text-[15px]/[22px]"
              style={{ '--clear': 'var(--clear-top, 1)' } as CSSProperties}>
              {isDone ? (
                <p className="inline-flex items-center gap-1.5 font-medium">
                  <CheckIcon className="shrink-0" />
                  <span>{OVERNIGHT_TASK.doneLabel}</span>
                </p>
              ) : isNight ? (
                <p className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <PhoneOffIcon className="shrink-0" />
                  <span className="font-medium">{OVERNIGHT_TASK.offLabel}</span>
                  <span className="tabular-nums opacity-75">
                    · {completedCount}/{OVERNIGHT_TASK.parts.length} done
                  </span>
                </p>
              ) : (
                <p className="opacity-85">{OVERNIGHT_TASK.prompt}</p>
              )}
            </div>
          </div>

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

        {/* Outside of `.through-night`, so that they can be read over the moon too. */}
        <ul
          aria-label="Parts of the task that go on at the same time"
          className="overnight-dolphin-pills pointer-events-none absolute inset-0 z-10">
          {OVERNIGHT_TASK.parts.map(({ name, action, from, to }, index) => {
            const state = phaseState(scrollProgress, from, to);
            return (
              <li
                key={name}
                data-state={state}
                style={
                  {
                    '--hx': `var(--hx-${index}, ${[30, 52, 74][index]}%)`,
                    '--hy': `var(--hy-${index}, 46%)`,
                    '--hclear': `var(--hclear-${index}, 1)`,
                  } as CSSProperties
                }
                className="overnight-dolphin-pill">
                <PhaseMark state={state} />
                <span className="overnight-pill-copy">
                  <span className="overnight-pill-app">{name}</span>
                  <span className="overnight-pill-action">{action}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
