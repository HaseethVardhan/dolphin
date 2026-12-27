import { type RefObject, useEffect, useRef } from 'react';

import { useShortcut } from '@/hooks/use-shortcut';

/** Whoever pressed the keys sooner after the card came meant something else, such as the message they were sending. */
const READ_MS = 700;

/**
 * Approves with the keyboard, and only what the user can see. A card that is out of sight is brought into sight
 * instead, and keys that are meant for a message stay with it.
 */
export function useApproveShortcut(
  card: RefObject<unknown>,
  approve: () => void,
  isEnabled: boolean,
): void {
  const shownAtRef = useRef(Infinity);

  useEffect(() => {
    shownAtRef.current = Date.now();
  }, []);

  useShortcut(
    'approve',
    () => {
      const typed = document.activeElement;
      if (typed instanceof HTMLTextAreaElement && typed.value.trim() !== '') return false;
      const element = card.current as HTMLElement | null;
      if (!element || Date.now() - shownAtRef.current < READ_MS) return;
      if (isInSight(element)) approve();
      else element.scrollIntoView({ block: 'center' });
    },
    isEnabled,
  );
}

/** Not behind the message box either, which floats over the end of the chat. */
function isInSight(element: HTMLElement): boolean {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  const isShown = (y: number) => {
    const shown = document.elementFromPoint((left + right) / 2, y);
    return shown !== null && element.contains(shown);
  };
  return isShown(top + 2) && isShown(bottom - 2);
}
