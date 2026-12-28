import type { AppStateStatus } from 'react-native';

import type { DictationSession } from '@/lib/dictation/session';

/** The part of `AppState` that this needs. */
interface Sight {
  readonly currentState: string | null | undefined;
  addEventListener: (type: 'change', listener: (state: AppStateStatus) => void) => { remove: () => void };
}

/** Android says that the app is back only after the user has answered its question. */
const BACK_WITHIN_MS = 1_500;

/**
 * Ends it when the app goes out of sight, because a phone lets no app listen then, but for calls. The question for the
 * microphone puts an app out of sight on Android too, so nothing counts before that is open. Gives back how to stop.
 */
export function endOutOfSight(sight: Sight, session: Pick<DictationSession, 'getState' | 'subscribe' | 'finish'>): () => void {
  let isListening = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const isAway = () => sight.currentState === 'background';
  const look = () => {
    const wasListening = isListening;
    isListening = session.getState()?.phase === 'listening';
    if (!isListening) clearTimeout(timer);
    if (!isListening || wasListening || !isAway()) return;
    // They may have left for good while they were asked.
    timer = setTimeout(() => {
      if (isAway()) session.finish();
    }, BACK_WITHIN_MS);
  };
  look();
  const unsubscribe = session.subscribe(look);
  const leaving = sight.addEventListener('change', (state) => {
    if (state === 'background' && isListening) session.finish();
  });
  return () => {
    clearTimeout(timer);
    unsubscribe();
    leaving.remove();
  };
}
