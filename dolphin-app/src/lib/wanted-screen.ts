import { SECTIONS } from '@/components/shell/sections';

const KEY = 'dolphin-wanted-screen';
/** The address of this page as it was opened, before anything has changed it. */
const OPENED = typeof window !== 'undefined' && window.location ? window.location.pathname + window.location.search : '';

/** The app itself has to have this screen, so that no link can lead anywhere else. */
export function screenIn(address: string | null): string | null {
  const path = address?.split('?')[0].replace(/\/$/, '');
  return address && SECTIONS.some(({ href }) => href === path && href !== '/chat') ? address : null;
}

/** Remembers where someone wanted to go who has to sign in first. For this tab only, which can go to Google and back. */
export function keepWantedScreen(): void {
  const screen = screenIn(OPENED);
  try {
    if (screen) window.sessionStorage.setItem(KEY, screen);
  } catch {
    // Without storage they are in the chat then, one step away.
  }
}

/** Null when it was asked for before, or when there is none. */
export function takeWantedScreen(): string | null {
  try {
    const screen = screenIn(window.sessionStorage.getItem(KEY));
    window.sessionStorage.removeItem(KEY);
    return screen;
  } catch {
    return null;
  }
}
