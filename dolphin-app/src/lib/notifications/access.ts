import { SECTIONS, type Section } from '@/components/shell/sections';

/**
 * Whether this device may show notifications.
 *
 * `unsupported`: it never can. `install`: an iPhone shows those of a website only once it is on the Home Screen.
 * `ask`: the system would ask the user. `blocked`: only the user can change it, in the settings of the system.
 */
export type Access = 'unsupported' | 'install' | 'ask' | 'blocked' | 'allowed';

/** Longer than this nobody waits to sign out. */
const LONGEST_SIGN_OUT_MS = 3_000;

/** False when it failed or took too long. */
export function isDoneInTime(work: Promise<unknown>): Promise<boolean> {
  return Promise.race([
    work.then(
      () => true,
      () => false,
    ),
    new Promise<false>((resolve) => setTimeout(() => resolve(false), LONGEST_SIGN_OUT_MS)),
  ]);
}

/** The screen that a notification is about. One from an older or newer server can say something else. */
export function screenOf(data: unknown): Section['href'] {
  const url = typeof data === 'object' && data !== null && 'url' in data ? data.url : undefined;
  return SECTIONS.find(({ href }) => href === url)?.href ?? '/chat';
}
