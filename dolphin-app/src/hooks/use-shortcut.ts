import type { ShortcutId } from '@/lib/shortcuts';

/** Does what `run` says when the user presses the keys. Only browsers tell of keys, so in the apps it does nothing. */
export function useShortcut(_id: ShortcutId, _run: () => boolean | void, _isEnabled = true): void {}

/** The same as pressing its keys. */
export function runShortcut(_id: ShortcutId): void {}

/** How a shortcut is written where there is a keyboard, and null elsewhere. */
export function shortcutLabel(_id: ShortcutId): string | null {
  return null;
}
