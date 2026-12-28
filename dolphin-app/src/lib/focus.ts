import { Platform } from 'react-native';

/**
 * Takes the focus when it is shown, on the web. For what comes in the place of the button that had it, or a keyboard
 * would start again at the top of the page. It is a ref, and needs `tabIndex={-1}` unless it can be pressed.
 */
export function focusWhenShown(element: unknown): void {
  if (Platform.OS === 'web') (element as HTMLElement | null)?.focus({ preventScroll: true });
}

/** False where there is no keyboard focus to lose. */
export function hasFocusIn(element: unknown): boolean {
  return Platform.OS === 'web' && element !== null && (element as HTMLElement).contains(document.activeElement);
}
