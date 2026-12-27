/** Everything that keys do besides typing. What is not in here has no shortcut, and the settings list all of it. */
export const SHORTCUTS = {
  commands: { keys: 'mod+k', label: 'Find a screen or command' },
  menu: { keys: 'mod+\\', label: 'Open or close the menu' },
  approve: { keys: 'mod+enter', label: 'Approve what Dolphin asks' },
  pause: { keys: 'escape', label: 'Pause the reply' },
  close: { keys: 'escape', label: 'Close what is open' },
} as const satisfies Record<string, { keys: string; label: string }>;

export type ShortcutId = keyof typeof SHORTCUTS;

export type Keys = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>;

/** `mod` is Command on Apple devices and Control elsewhere, as people know it from every other app. */
export function isPressed(keys: string, event: Keys, isApple: boolean): boolean {
  const parts = keys.split('+');
  const key = parts.at(-1) ?? '';
  const hasMod = parts.includes('mod');
  const [mod, other] = isApple ? [event.metaKey, event.ctrlKey] : [event.ctrlKey, event.metaKey];
  if (mod !== hasMod || other || event.altKey || event.shiftKey) return false;
  if (event.key.toLowerCase() === key) return true;
  // By its place on the keyboard: a German one has no key for it, and a Hindi or Russian one no Latin letters.
  if (key === '\\') return event.code === 'Backslash';
  return key.length === 1 && !/^[\x20-\x7e]$/.test(event.key) && event.code === `Key${key.toUpperCase()}`;
}

const SYMBOLS: Record<string, string> = { enter: '↵', escape: 'Esc' };

/** As it is written on the keys: ⌘K, or Ctrl K. */
export function keysLabel(keys: string, isApple: boolean): string {
  return keys
    .split('+')
    .map((part) => (part === 'mod' ? (isApple ? '⌘' : 'Ctrl') : (SYMBOLS[part] ?? part.toUpperCase())))
    .join(isApple ? '' : ' ');
}
