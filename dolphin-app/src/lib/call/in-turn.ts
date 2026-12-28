import type { CallAudio } from '@/lib/call/audio-types';

/** The one that is being opened, which can take as long as the user needs to allow it. */
let pending: Promise<void> | null = null;

/**
 * Opens the microphone once nobody else is opening it. A call can begin while the microphone for a message is still being
 * opened, and the other way round. That one is closed as soon as it is there, and closing turns off the sound of
 * the whole app, so it has to be over before the next one begins.
 *
 * With nobody else it opens at once: a browser lets a page listen only right after a tap.
 */
export function inTurn(open: () => Promise<CallAudio>): Promise<CallAudio> {
  const opening = pending ? pending.then(open) : open();
  // Whoever has waited for it closes it right after it is there, so the next one comes after that.
  const over = opening.then(nextTask, nextTask);
  pending = over;
  void over.then(() => {
    if (pending === over) pending = null;
  });
  return opening;
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
