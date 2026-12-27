import { useLayoutEffect, useRef } from 'react';
import { useReducedMotion } from 'react-native-reanimated';

import { BUBBLE, BUBBLE_PLACE, FADE_MS, RISE, START_SCALE } from '@/components/chat/rise';
import type {
  easeTo as nativeEase,
  glideToEnd as nativeGlide,
  TakeOffProps,
} from '@/components/chat/take-off';
import { cn } from '@/components/ui/styles';
import { springPoints } from '@/lib/spring';

const SMALL_STEP = 12;
/** The chat and the message share it, so they move as one. */
const TIMING = {
  duration: RISE.duration,
  easing: `linear(${springPoints(RISE.damping).join()})`,
};

/** The round button carries this id, so a message knows where it comes from. */
export const SEND_BUTTON_ID = 'send-button';

/**
 * The message rises from under the send button and grows to its size on the way. It is one movement,
 * together with the chat that makes room for it, so nothing looks thrown.
 */
export function TakeOff({ children }: TakeOffProps) {
  const ref = useRef<HTMLDivElement>(null);
  const isMotionReduced = useReducedMotion();

  useLayoutEffect(() => {
    if (isMotionReduced) return;
    let isGone = false;
    // After the list has moved up for the new message, and still before the next paint.
    queueMicrotask(() => {
      const bubble = ref.current;
      const button = document.getElementById(SEND_BUTTON_ID)?.getBoundingClientRect();
      if (isGone || !bubble || !button) return;

      // Measured where the glide of the chat has it now, so this is only what is left to go.
      const place = bubble.getBoundingClientRect();
      const x = button.right - place.right;
      const y = button.bottom - place.bottom;
      bubble.animate(
        [{ transform: `translate(${x}px, ${y}px) scale(${START_SCALE})` }, { transform: 'none' }],
        TIMING,
      );
      bubble.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: FADE_MS,
        easing: 'ease-out',
      });
    });
    return () => {
      isGone = true;
    };
  }, [isMotionReduced]);

  return (
    <div ref={ref} className={cn('origin-bottom-right', BUBBLE_PLACE, BUBBLE)}>
      {children}
    </div>
  );
}

/**
 * Shows the end of the list at once, and lets what was there before glide up to make room. The end can
 * still move on the way, when the message box shrinks or a reply begins: `follow` bends the glide to it.
 * Until `onEnd`, only `follow` may scroll the list, because the browser counts the glide as content.
 */
export const glideToEnd: typeof nativeGlide = (view, onEnd) => {
  const list = view.getScrollableNode() as HTMLElement;
  const content = list.firstElementChild as HTMLElement | null;
  if (!content) return null;

  const before = list.scrollTop;
  const end = () => Math.max(0, content.offsetHeight - list.clientHeight);
  const way = () => [
    { transform: `translateY(${Math.max(0, end() - before)}px)` },
    { transform: 'none' },
  ];
  if (end() <= before) return null;

  const animation = content.animate(way(), TIMING);
  const follow = () => {
    // The place it left stays the same, and so does the time, so the glide goes on without a jump.
    (animation.effect as KeyframeEffect).setKeyframes(way());
    list.scrollTop = end();
    return true;
  };
  follow();
  // Also when it is cut short, such as when the user leaves.
  const finish = () => {
    measureAgain(content);
    onEnd();
  };
  animation.finished.then(finish, finish);
  return { follow, isAt: (offset) => Math.abs(offset - end()) < 2 };
};

/**
 * Goes to `offset`, or to the end of the list. The list is there at once, and what was on the screen
 * glides up to make room. What comes quickly adds up to one movement. A few pixels are something that
 * grows softly by itself, and need no movement of their own. With nothing `added` it does not glide.
 */
export const easeTo: typeof nativeEase = (view, offset, added) => {
  const list = view.getScrollableNode() as HTMLElement;
  const content = list.firstElementChild as HTMLElement | null;
  if (!content) return;

  const before = list.scrollTop;
  // `scrollHeight` would count the glide that is still going on.
  const end = Math.max(0, content.offsetHeight - list.clientHeight);
  list.scrollTop = Math.min(end, offset ?? end);
  const moved = list.scrollTop - before;
  if (added === 0 || moved < SMALL_STEP) return;
  const animation = content.animate(
    [{ transform: `translateY(${moved}px)` }, { transform: 'none' }],
    { ...TIMING, composite: 'add' },
  );
  const finish = () => measureAgain(content);
  animation.finished.then(finish, finish);
};

/**
 * Chrome goes on counting a glide as content after it has ended, so the list could be scrolled past its
 * end. It forgets the glide when the layout changes.
 */
function measureAgain(content: HTMLElement): void {
  content.style.marginBottom = '1px';
  void content.offsetHeight;
  content.style.marginBottom = '';
}
