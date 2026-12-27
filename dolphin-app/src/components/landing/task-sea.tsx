import { type RefObject, useEffect, useRef, useState } from 'react';
import { useUniwind } from 'uniwind';

import { type Pointer, Sea, STILL_AT } from '@/components/landing/sea';
import { Icon } from '@/components/ui/icon';

/** A longer gap means that the page was hidden, and the sea goes on from where it was. */
const LONGEST_STEP = 0.05;
const SHARPEST = 2;
/** Between the words and the sea. A narrow screen has its whole sky there. */
const ROOM = { wide: 52, narrow: 92 };

interface TaskSeaProps {
  /** What the sea has to stay under. */
  wordsRef: RefObject<HTMLElement | null>;
}

/** The sea of tasks behind the first words of the page. It fills the element around it. */
export function TaskSea({ wordsRef }: TaskSeaProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeRef = useRef(0);
  const { theme } = useUniwind();
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    const frame = canvas?.parentElement;
    if (!canvas || !context || !frame || !wordsRef.current) return;

    const sea = new Sea(context);
    const pointer: Pointer = { x: 0, y: 0, strength: 0 };
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let isPointed = false;
    let isSeen = true;
    let request = 0;
    let last = 0;
    sea.setTheme(theme === 'dark' ? 'dark' : 'light');

    const isStill = () => isPaused || calm.matches;
    const show = () => sea.draw(calm.matches ? STILL_AT : timeRef.current, pointer);
    function move(now: number) {
      request = requestAnimationFrame(move);
      timeRef.current += Math.min((now - last) / 1000, LONGEST_STEP);
      last = now;
      pointer.strength += ((isPointed ? 1 : 0) - pointer.strength) * 0.06;
      show();
    }
    function start() {
      cancelAnimationFrame(request);
      if (isStill() || !isSeen) return show();
      last = performance.now();
      request = requestAnimationFrame(move);
    }
    function fit() {
      const { width, height, top } = frame!.getBoundingClientRect();
      // Another page is shown, and this one waits behind it.
      if (width <= 0 || height <= 0) return;
      const share = parseFloat(getComputedStyle(canvas!).getPropertyValue('--horizon'));
      // On a short screen the words reach further down, and the sea starts under them.
      const { bottom } = wordsRef.current!.getBoundingClientRect();
      const horizon = Math.max(share * height, bottom - top + (width >= 1024 ? ROOM.wide : ROOM.narrow));
      const sharpness = Math.min(window.devicePixelRatio, SHARPEST);
      canvas!.width = Math.round(width * sharpness);
      canvas!.height = Math.round(height * sharpness);
      context!.setTransform(sharpness, 0, 0, sharpness, 0, 0);
      sea.resize(width, height, horizon, bottom - top, sharpness);
      show();
    }
    function point({ clientX, clientY, pointerType }: PointerEvent) {
      const { left, top } = canvas!.getBoundingClientRect();
      isPointed = pointerType === 'mouse';
      pointer.x = clientX - left;
      pointer.y = clientY - top;
    }
    const leave = () => (isPointed = false);

    const sizes = new ResizeObserver(fit);
    const sight = new IntersectionObserver(([entry]) => {
      isSeen = entry.isIntersecting;
      start();
    });
    sizes.observe(frame);
    sizes.observe(wordsRef.current);
    sight.observe(canvas);
    frame.addEventListener('pointermove', point);
    frame.addEventListener('pointerleave', leave);
    calm.addEventListener('change', start);
    // The words are measured, so they have to be in their own font.
    let isGone = false;
    document.fonts.load('500 20px "Instrument Sans"').then(() => {
      if (isGone) return;
      fit();
      canvas.dataset.ready = '';
    });
    return () => {
      isGone = true;
      cancelAnimationFrame(request);
      sizes.disconnect();
      sight.disconnect();
      frame.removeEventListener('pointermove', point);
      frame.removeEventListener('pointerleave', leave);
      calm.removeEventListener('change', start);
    };
  }, [theme, isPaused, wordsRef]);

  return (
    <>
      <canvas ref={canvasRef} aria-hidden="true" className="sea absolute inset-0 -z-10 size-full" />
      <button
        type="button"
        aria-label={isPaused ? 'Play the animation' : 'Pause the animation'}
        onClick={() => setIsPaused(!isPaused)}
        className="key absolute bottom-6 right-5 flex size-9 cursor-pointer items-center justify-center rounded-full border border-border bg-background/85 text-foreground hover:border-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground motion-reduce:hidden sm:right-8 pointer-coarse:size-11">
        <Icon name={isPaused ? 'play' : 'pause'} size={14} />
      </button>
    </>
  );
}
