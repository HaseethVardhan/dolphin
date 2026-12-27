import { type RefObject, useEffect, useRef } from 'react';
import { useUniwind } from 'uniwind';

import type { Theme } from '@/components/landing/water';

/** A longer gap means that the page was hidden, and the scene goes on from where it was. */
const LONGEST_STEP = 0.05;
const SHARPEST = 2;

/** A picture that moves. `draw` shows one moment and keeps nothing, so it can stop and go on at any time. */
export interface Scene {
  setTheme(theme: Theme): void;
  resize(width: number, height: number, sharpness: number): void;
  draw(time: number): void;
}

/** `frame` is the element that the canvas fills. */
export type SceneType<T extends Scene> = new (context: CanvasRenderingContext2D, frame: HTMLElement) => T;

interface SceneOptions {
  /** The moment that is shown to everyone who wants less motion. */
  stillAt?: number;
}

export interface RunningScene<T extends Scene> {
  scene: T;
  /** Shows a change at once, also when nothing moves. */
  show: () => void;
}

/** Runs a scene on a canvas for as long as it can be seen. */
export function useScene<T extends Scene>(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  SceneOfType: SceneType<T>,
  { stillAt = 0 }: SceneOptions = {},
): RefObject<RunningScene<T> | null> {
  const { theme } = useUniwind();
  const timeRef = useRef(0);
  const runningRef = useRef<RunningScene<T> | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    const frame = canvas?.parentElement;
    if (!canvas || !context || !frame) return;

    const scene = new SceneOfType(context, frame);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let isSeen = false;
    let hasSize = false;
    let request = 0;
    let last = 0;
    scene.setTheme(theme === 'dark' ? 'dark' : 'light');

    function show() {
      if (hasSize) scene.draw(calm.matches ? stillAt : timeRef.current);
    }
    function move(now: number) {
      request = requestAnimationFrame(move);
      timeRef.current += Math.min((now - last) / 1000, LONGEST_STEP);
      last = now;
      show();
    }
    function start() {
      rest();
      if (!isSeen) return;
      if (calm.matches) return show();
      last = performance.now();
      request = requestAnimationFrame(move);
    }
    function rest() {
      cancelAnimationFrame(request);
    }
    function fit() {
      const { width, height } = frame!.getBoundingClientRect();
      // Another page is shown, and this one waits behind it.
      hasSize = width > 0 && height > 0;
      if (!hasSize) return;
      const sharpness = Math.min(window.devicePixelRatio, SHARPEST);
      canvas!.width = Math.round(width * sharpness);
      canvas!.height = Math.round(height * sharpness);
      context!.setTransform(sharpness, 0, 0, sharpness, 0, 0);
      scene.resize(width, height, sharpness);
      show();
    }
    const sizes = new ResizeObserver(fit);
    const sight = new IntersectionObserver(([entry]) => {
      isSeen = entry.isIntersecting;
      start();
    });
    sizes.observe(frame);
    sight.observe(canvas);
    calm.addEventListener('change', start);
    runningRef.current = { scene, show };
    return () => {
      rest();
      sizes.disconnect();
      sight.disconnect();
      calm.removeEventListener('change', start);
      runningRef.current = null;
    };
  }, [canvasRef, SceneOfType, theme, stillAt]);

  return runningRef;
}
