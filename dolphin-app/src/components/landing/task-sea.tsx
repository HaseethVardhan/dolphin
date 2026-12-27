import { type RefObject, useEffect, useEffectEvent, useRef } from 'react';
import { useUniwind } from 'uniwind';

import { floatLineOf, type Pointer, ROUND, Sea, STILL_AT, STILL_BESIDE_FLOAT_AT } from '@/components/landing/sea';

/** A longer gap means that the page was hidden, and the sea goes on from where it was. */
const LONGEST_STEP = 0.05;
const SHARPEST = 2;
/** How exactly the edge of the water follows the waves along something that floats, in pixels. */
const SURFACE_STEP = 12;
/** Between the words and the sea. A narrow screen has its whole sky there. */
const ROOM = { wide: 52, narrow: 92 };

interface TaskSeaProps {
  /** What the sea has to stay under. */
  wordsRef: RefObject<HTMLElement | null>;
  /** Something that lies in the water. The sea hides its lower end, and moves what is in it. */
  floatRef?: RefObject<HTMLElement | null>;
  /** Dolphin starts its leaps again. */
  onRound?: () => void;
}

/** The sea of tasks behind the first words of the page. It fills the element around it. */
export function TaskSea({ wordsRef, floatRef, onRound }: TaskSeaProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeRef = useRef(0);
  const { theme } = useUniwind();

  const startRound = useEffectEvent(() => onRound?.());

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    const frame = canvas?.parentElement;
    if (!canvas || !context || !frame || !wordsRef.current) return;

    const sea = new Sea(context);
    const pointer: Pointer = { x: 0, y: 0, strength: 0 };
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stillAt = floatRef ? STILL_BESIDE_FLOAT_AT : STILL_AT;
    let isPointed = false;
    let isSeen = true;
    let request = 0;
    let last = 0;
    sea.setTheme(theme === 'dark' ? 'dark' : 'light');

    /** Where the picture is inside of what floats. */
    let float: { x: number; y: number; width: number } | null = null;

    function show() {
      const time = calm.matches ? stillAt : timeRef.current;
      sea.draw(time, pointer);
      const element = floatRef?.current;
      if (!element || !float) return;
      const { x, y, width } = float;
      const { heave, tilt, surfaceAt } = sea.floatAt(time);
      const surface = Array.from({ length: Math.ceil(width / SURFACE_STEP) + 1 }, (_, index) => {
        const at = Math.min(width, index * SURFACE_STEP);
        return `${at}px ${(surfaceAt(at - x) + y).toFixed(1)}px`;
      });
      const end = surfaceAt(-x) + y;
      element.style.clipPath = `polygon(-999px -99px, -999px ${end}px, ${surface.join(',')}, ${width + 99}px ${end}px, ${width + 99}px -99px)`;
      element.style.setProperty('--heave', `${heave.toFixed(2)}px`);
      element.style.setProperty('--tilt', `${tilt.toFixed(4)}rad`);
    }
    function move(now: number) {
      request = requestAnimationFrame(move);
      const round = Math.floor(timeRef.current / ROUND);
      // The first frame can be from just before the start.
      timeRef.current += Math.max(0, Math.min((now - last) / 1000, LONGEST_STEP));
      if (Math.floor(timeRef.current / ROUND) > round) startRound();
      last = now;
      pointer.strength += ((isPointed ? 1 : 0) - pointer.strength) * 0.06;
      show();
    }
    function start() {
      cancelAnimationFrame(request);
      if (calm.matches || !isSeen) return show();
      last = performance.now();
      request = requestAnimationFrame(move);
    }
    function fit() {
      const { width, height, top, left } = frame!.getBoundingClientRect();
      // Another page is shown, and this one waits behind it.
      if (width <= 0 || height <= 0) return;
      const share = parseFloat(getComputedStyle(canvas!).getPropertyValue('--horizon'));
      // On a short screen the words reach further down, and the sea starts under them.
      const { bottom } = wordsRef.current!.getBoundingClientRect();
      const horizon = Math.max(share * height, bottom - top + (width >= 1024 ? ROOM.wide : ROOM.narrow));
      const body = floatRef?.current?.getBoundingClientRect();
      if (body) {
        float = { x: left - body.left, y: top - body.top, width: body.width };
        // How much of it is above the water, so that it can end just below.
        floatRef!.current!.style.setProperty('--dry', `${Math.round(floatLineOf(width, horizon) - (body.top - top))}px`);
        sea.setFloat({ left: body.left - left, right: body.right - left, top: body.top - top });
      }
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
  }, [theme, wordsRef, floatRef]);

  return <canvas ref={canvasRef} aria-hidden="true" className="sea absolute inset-0 -z-10 size-full" />;
}
