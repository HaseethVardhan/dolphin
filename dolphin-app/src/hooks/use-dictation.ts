import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { openAudio } from '@/lib/call/audio';
import { inTurn } from '@/lib/call/in-turn';
import { stopSample } from '@/lib/call/sample';
import { endOutOfSight } from '@/lib/dictation/in-sight';
import { type Dictated, DictationSession, type DictationState } from '@/lib/dictation/session';
import { openLine, tokenOf } from '@/lib/open-line';

const KEEP_AWAKE = 'dictation';

interface UseDictation {
  /** Null while nobody dictates. */
  state: DictationState | null;
  /** Call it right after a tap, because browsers let a page listen only then. */
  start: () => void;
  finish: () => void;
  cancel: () => void;
  getLevel: () => number;
}

/** Writes down what this user says. `onEnd` gets all of it once it is over, unless they cancelled. */
export function useDictation(userId: string, onEnd: (dictated: Dictated) => void): UseDictation {
  const [session] = useState(
    () =>
      new DictationSession({
        openAudio: (handlers) => inTurn(() => openAudio(handlers, 'dictation')),
        openLine: () => openLine('/dictation'),
        getToken: (wasRefused) => tokenOf(userId, wasRefused),
      }),
  );
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const isOn = state !== null;
  const tell = useEffectEvent(onEnd);

  useEffect(() => session.whenOver((dictated) => tell(dictated)), [session]);
  // Signing out ends it too, and then nobody may read it.
  useEffect(() => session.cancel, [session]);

  useEffect(() => {
    if (!isOn) return;
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => {});
    const stopWatching = Platform.OS === 'web' ? null : endOutOfSight(AppState, session);
    return () => {
      stopWatching?.();
      void deactivateKeepAwake(KEEP_AWAKE).catch(() => {});
    };
  }, [isOn, session]);

  return {
    state,
    start: () => {
      stopSample();
      void session.start();
    },
    finish: () => session.finish(),
    cancel: session.cancel,
    getLevel: session.level,
  };
}
