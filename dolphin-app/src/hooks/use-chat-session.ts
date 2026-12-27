import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { createChatApi } from '@/lib/chat/api';
import { keeperOf } from '@/lib/chat/kept';
import { ChatSession } from '@/lib/chat/session';
import { createUuid } from '@/lib/uuid';

/** The user's chat, open for as long as the caller is on the screen. */
export function useChatSession(userId: string): ChatSession {
  const [session] = useState(
    () => new ChatSession(createChatApi(userId), createUuid, keeperOf(userId)),
  );

  useEffect(() => {
    session.setHidden(AppState.currentState === 'background');
    session.open();

    const appState = AppState.addEventListener('change', (next) => {
      session.setHidden(next === 'background');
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

  return session;
}
