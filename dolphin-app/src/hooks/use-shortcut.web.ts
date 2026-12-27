import { useEffect, useEffectEvent } from 'react';

import { isPressed, keysLabel, type ShortcutId, SHORTCUTS } from '@/lib/shortcuts';
import { HAS_KEYBOARD } from '@/lib/touch';

const IS_APPLE = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

interface Entry {
  id: ShortcutId;
  run: () => boolean | void;
}

/** What came last is on top of the rest, so it is asked first. */
const entries: Entry[] = [];

function handleKeyDown(event: KeyboardEvent): void {
  // Safari says with the key code alone that a key only belongs to a word that is being picked.
  if (event.isComposing || event.keyCode === 229) return;
  // A dialog has the keyboard to itself. Only what opened it can close it again.
  const isInDialog = document.querySelector('dialog[open]') !== null;
  for (const { id, run } of [...entries].reverse()) {
    if (!isPressed(SHORTCUTS[id].keys, event, IS_APPLE) || (isInDialog && id !== 'commands')) continue;
    // Held down, it would do the same again and again.
    if (!event.repeat && run() === false) continue;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
}

/** Does what `run` says when the user presses the keys. When that is `false`, they do what they always do. */
export function useShortcut(id: ShortcutId, run: () => boolean | void, isEnabled = true): void {
  const runLatest = useEffectEvent(run);

  useEffect(() => {
    if (!isEnabled) return;
    const entry = { id, run: () => runLatest() };
    // Before the message box, which keeps its keys to itself.
    if (entries.length === 0) window.addEventListener('keydown', handleKeyDown, true);
    entries.push(entry);
    return () => {
      entries.splice(entries.indexOf(entry), 1);
      if (entries.length === 0) window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [id, isEnabled]);
}

/** The same as pressing its keys. */
export function runShortcut(id: ShortcutId): void {
  entries.findLast((entry) => entry.id === id)?.run();
}

/** How a shortcut is written where there is a keyboard, and null elsewhere. */
export function shortcutLabel(id: ShortcutId): string | null {
  return HAS_KEYBOARD ? keysLabel(SHORTCUTS[id].keys, IS_APPLE) : null;
}
