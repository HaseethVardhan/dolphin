import { getRandomBytes } from 'expo-crypto';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { createChatApi } from '@/lib/chat/api';
import { ChatSession } from '@/lib/chat/session';

/** `crypto.randomUUID` is missing on a page opened from another computer without HTTPS. */
function createUuid(): string {
  const bytes = getRandomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export function useChat(userId: string) {
  const [session] = useState(() => new ChatSession(createChatApi(userId), createUuid));
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);

  useEffect(() => {
    session.open();

    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        session.open();
      } else if (next === 'background' && Platform.OS !== 'web') {
        // The system cuts our connections there, and the server goes on without us.
        session.close();
      }
    });

    function reconnect() {
      session.close();
      session.open();
    }
    if (Platform.OS === 'web') window.addEventListener('online', reconnect);

    return () => {
      appState.remove();
      if (Platform.OS === 'web') window.removeEventListener('online', reconnect);
      session.close();
    };
  }, [session]);

  return { ...state, session };
}
