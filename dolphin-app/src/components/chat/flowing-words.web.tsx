import { type CSSProperties, Fragment, useLayoutEffect, useRef } from 'react';
import { useReducedMotion } from 'react-native-reanimated';

import type { FlowingWordsProps } from '@/components/chat/flowing-words';

const GLIDE = { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', composite: 'add' } as const;
/** The same as `spoken-change` in `global.css`, for words that stay and cannot glide to their place. */
const MELT = { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
/** A word that is wider than a line has to break, and what is animated by itself cannot. */
const LONGEST_WORD = 22;

/**
 * See `.spoken-word` in `global.css`. A word whose place moves along its line glides there. When most of the sentence is
 * another, as in Hindi that was first heard in English letters, it would glide across the others, so all of it melts over.
 */
export function FlowingWords({ words }: FlowingWordsProps) {
  const elements = useRef(new Map<number, HTMLElement>());
  const places = useRef(new Map<number, { left: number; top: number }>());
  const isMotionReduced = useReducedMotion();

  useLayoutEffect(() => {
    const next = new Map<number, { left: number; top: number }>();
    // All are read before any is moved, or the browser would lay out the text for each of them. A glide does not count.
    for (const [key, { offsetLeft: left, offsetTop: top }] of elements.current) next.set(key, { left, top });
    const moved = [...next].flatMap(([key, { left, top }]) => {
      const before = places.current.get(key);
      return before && (before.top !== top || before.left !== left) ? [{ key, left, top, before }] : [];
    });
    const changed = words.filter(({ key, enters }) => enters === 'change' && !places.current.has(key)).length;
    const isRewritten = changed > moved.length;
    places.current = next;
    if (isMotionReduced) return;
    for (const { key, left, top, before } of moved) {
      const element = elements.current.get(key);
      // To another line it would fly across the text.
      if (isRewritten || before.top !== top) element?.animate([{ opacity: 0.45, filter: 'blur(2px)' }, { opacity: 1, filter: 'blur(0)' }], MELT);
      else element?.animate([{ transform: `translateX(${before.left - left}px)` }, { transform: 'none' }], GLIDE);
    }
  }, [isMotionReduced, words]);

  return words.map(({ key, space, text, enters, waitMs, isFinished }) => (
    <Fragment key={key}>
      {space}
      <span
        ref={(element) => {
          if (element) elements.current.set(key, element);
          else elements.current.delete(key);
        }}
        className="spoken-word"
        data-enters={enters}
        data-finished={isFinished || undefined}
        style={{ '--wait': `${waitMs}ms`, ...(text.length > LONGEST_WORD && { display: 'inline' }) } as CSSProperties}>
        {text}
      </span>
    </Fragment>
  ));
}
