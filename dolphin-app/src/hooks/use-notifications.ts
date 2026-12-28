import { useSyncExternalStore } from 'react';

import type { Access } from '@/lib/notifications/access';
import {
  changeKind,
  hideWords,
  type NotificationKind,
  type NotificationSettings,
  readSettings,
} from '@/lib/notifications/api';
import { askForAccess, readAccess, register, unregister } from '@/lib/notifications/device';
import { readPreference, setPreference, usePreference } from '@/lib/preferences';

interface State {
  userId: string | null;
  /** Null until it is known. */
  access: Access | null;
  settings: NotificationSettings | null;
}

/** The same for every screen: they all stay mounted, and what is changed on one shows on the others. */
let state: State = { userId: null, access: null, settings: null };
const listeners = new Set<() => void>();

function set(change: Partial<State>): void {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What the user has turned off, and whether this device may notify them. They can change it outside of the app. */
export async function lookAtNotifications(userId: string): Promise<void> {
  if (state.userId !== userId) set({ userId, access: null, settings: null });
  // A phone can be asked without the server, and what it knew last still holds.
  const settings = await readSettings(userId).catch(() => state.settings);
  const access = await readAccess(settings?.webPushKey ?? null);
  if (state.userId === userId) set({ settings, access });
}

/** Tells the server that this device is still there. It never asks the user for anything. */
export async function registerIfOn(userId: string): Promise<void> {
  const { access, settings } = state;
  if (access !== 'allowed' || !readPreference('wantsNotifications')) return;
  await register(userId, settings?.webPushKey ?? null);
}

/** False when the user or the system said no. Throws when it is allowed but did not work. */
export async function turnOnNotifications(userId: string): Promise<boolean> {
  const webPushKey = state.settings?.webPushKey ?? null;
  // Before anything else, because Safari asks only right after a press.
  if (state.access === 'ask') await askForAccess();
  const access = await readAccess(webPushKey);
  set({ access });
  if (access !== 'allowed') return false;
  try {
    await register(userId, webPushKey);
  } catch (error) {
    // Or it would say that they are on.
    setPreference('wantsNotifications', false);
    throw error;
  }
  setPreference('wantsNotifications', true);
  return true;
}

export async function turnOffNotifications(userId: string): Promise<void> {
  setPreference('wantsNotifications', false);
  await unregister(userId);
}

/** Shows it at once, and takes it back when the server could not be told. */
export async function setKind(userId: string, kind: NotificationKind, isOn: boolean): Promise<void> {
  const { settings } = state;
  if (!settings) return;
  const others = settings.muted.filter((muted) => muted !== kind);
  set({ settings: { ...settings, muted: isOn ? others : [...others, kind] } });
  try {
    await changeKind(userId, kind, isOn);
  } catch (error) {
    if (state.settings) {
      const kept = state.settings.muted.filter((muted) => muted !== kind);
      set({ settings: { ...state.settings, muted: isOn ? [...kept, kind] : kept } });
    }
    throw error;
  }
}

/** The same for whether they say what they are about. */
export async function setHidesWords(userId: string, hidesWords: boolean): Promise<void> {
  const show = (next: boolean) => state.settings && set({ settings: { ...state.settings, hidesWords: next } });
  show(hidesWords);
  try {
    await hideWords(userId, hidesWords);
  } catch (error) {
    show(!hidesWords);
    throw error;
  }
}

export function useNotifications(): Omit<State, 'userId'> & { isOn: boolean } {
  const { access, settings } = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
  const isWanted = usePreference('wantsNotifications');
  return { access, settings, isOn: access === 'allowed' && isWanted };
}
