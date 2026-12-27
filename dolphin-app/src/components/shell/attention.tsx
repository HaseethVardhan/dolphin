import { usePathname, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { AppState } from 'react-native';

import { lookAtNotifications, registerIfOn } from '@/hooks/use-notifications';
import { idleMs } from '@/lib/idle';
import { tellWhetherHere } from '@/lib/notifications/api';
import { clearShown, onTap } from '@/lib/notifications/device';
import { createUuid } from '@/lib/uuid';

/** The server takes the user for gone 45 seconds after it last heard from here. */
const SAY_EVERY_MS = 30_000;
/** Who has not touched anything for so long may have walked away from a screen that is still on. */
const AWAY_AFTER_MS = 2 * 60_000;
/** Who touched something so shortly before they left has seen what there was. */
const JUST_NOW_MS = 60_000;

/**
 * Connects notifications with what the user looks at: it says when they are here and need none, opens the screen
 * that one is about, and takes away those that they see in the chat now.
 */
export function Attention({ userId }: { userId: string }) {
  const router = useRouter();
  const isInChat = usePathname() === '/chat';
  /** The user can have it open in several places, and leave one of them. */
  const [id] = useState(createUuid);

  useEffect(() => onTap((screen) => router.navigate(screen)), [router]);

  const say = useEffectEvent((isOpen: boolean) => {
    const idle = Math.max(0, Math.round(idleMs()));
    const presence = isOpen
      ? { id, isHere: idle < AWAY_AFTER_MS, idleMs: idle }
      : { id, isHere: false, idleMs: idle < JUST_NOW_MS ? 0 : idle };
    // Without it Dolphin only notifies them of something that they see.
    tellWhetherHere(userId, presence).catch(() => {});
  });
  const look = useEffectEvent(() => {
    // They may have changed it in the settings of the system, and the address of a device can change by itself.
    lookAtNotifications(userId)
      .then(() => registerIfOn(userId))
      .catch((error) => console.warn('[Notifications]', error));
  });

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const come = () => {
      clearInterval(timer);
      timer = setInterval(() => say(true), SAY_EVERY_MS);
      say(true);
      look();
    };
    const leave = () => {
      clearInterval(timer);
      say(false);
    };
    if (AppState.currentState !== 'background') come();
    // iOS is `inactive` for as long as a finger pulls something over the app.
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') come();
      else if (next === 'background') leave();
    });
    return () => {
      clearInterval(timer);
      appState.remove();
    };
  }, []);

  useEffect(() => {
    if (!isInChat) return;
    const clear = () => clearShown().catch((error) => console.warn('[Notifications]', error));
    if (AppState.currentState === 'active') void clear();
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') void clear();
    });
    return () => appState.remove();
  }, [isInChat]);

  return null;
}
