import { Platform } from 'react-native';

const KEY = 'dolphin-first-task';
/** Long enough to confirm an email address, and short enough to not surprise anyone later. */
const LASTS_MS = 24 * 60 * 60 * 1000;

/** Keeps what a visitor typed on the landing page until they are signed in. It never leaves the browser. */
export function keepFirstTask(text: string): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ text, keptAt: Date.now() }));
  } catch {
    // Without storage they type it again in the chat.
  }
}

export function readFirstTask(): string {
  if (Platform.OS !== 'web') return '';
  try {
    const { text, keptAt } = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    return typeof text === 'string' && Date.now() - keptAt < LASTS_MS ? text : '';
  } catch {
    return '';
  }
}

export function forgetFirstTask(): void {
  if (Platform.OS !== 'web') return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept either.
  }
}
