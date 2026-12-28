import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { Uniwind } from 'uniwind';

import { PACES, type Pace, type VoiceId, VOICES } from '@/lib/call/voices';
import { PREFERENCES_KEY } from '@/lib/preferences-key';

const THEMES = ['system', 'light', 'dark'] as const;

/** Choices that stay on this device. */
export interface Preferences {
  theme: (typeof THEMES)[number];
  /** Whether Dolphin moves. The system's own setting for less motion comes first. */
  isDolphinLively: boolean;
  /** Whether the menu stays open where there is room for it. */
  isMenuOpen: boolean;
  /** The users who know where their voice goes in a call, and agreed to it. */
  agreedToCalls: string[];
  /** The same for a message that they speak. */
  agreedToDictation: string[];
  voice: VoiceId;
  callPace: Pace;
  /** Whether this device is notified, once the system allows it. */
  wantsNotifications: boolean;
  /** Who has met Dolphin on this device, and what it calls them. */
  welcomed: { userId: string; name: string } | null;
}

const DEFAULTS: Preferences = {
  theme: 'system',
  isDolphinLively: true,
  isMenuOpen: true,
  agreedToCalls: [],
  agreedToDictation: [],
  voice: 'ishita',
  callPace: 'natural',
  wantsNotifications: true,
  welcomed: null,
};
const listeners = new Set<() => void>();
let preferences = read();

function read(): Preferences {
  try {
    const saved =
      Platform.OS === 'web'
        ? window.localStorage.getItem(PREFERENCES_KEY)
        : SecureStore.getItem(PREFERENCES_KEY);
    const { theme, voice, callPace, ...others }: Partial<Preferences> = JSON.parse(saved ?? '{}');
    // Uniwind stops the app when it is given a theme it does not know.
    return {
      ...DEFAULTS,
      ...others,
      theme: THEMES.find((known) => known === theme) ?? 'system',
      voice: VOICES.find(({ id }) => id === voice)?.id ?? DEFAULTS.voice,
      callPace: PACES.find(({ value }) => value === callPace)?.value ?? DEFAULTS.callPace,
    };
  } catch {
    // There is no storage while a page is rendered to HTML, or when the browser blocks it.
    return DEFAULTS;
  }
}

export function readPreference<Name extends keyof Preferences>(name: Name): Preferences[Name] {
  return preferences[name];
}

export function setPreference<Name extends keyof Preferences>(
  name: Name,
  value: Preferences[Name],
): void {
  preferences = { ...preferences, [name]: value };
  if (name === 'theme') applyTheme();
  for (const listener of listeners) listener();
  try {
    const text = JSON.stringify(preferences);
    if (Platform.OS === 'web') window.localStorage.setItem(PREFERENCES_KEY, text);
    else SecureStore.setItem(PREFERENCES_KEY, text);
  } catch {
    // The choice still holds until the app closes.
  }
}

export function usePreference<Name extends keyof Preferences>(name: Name): Preferences[Name] {
  return useSyncExternalStore(
    subscribe,
    () => preferences[name],
    () => DEFAULTS[name],
  );
}

/** Somebody else who used this device before cannot agree for them. */
export function useHasAgreedToCalls(userId: string): boolean {
  return usePreference('agreedToCalls').includes(userId);
}

export function agreeToCalls(userId: string): void {
  setPreference('agreedToCalls', [...readPreference('agreedToCalls'), userId]);
}

/** Who agreed to calls knows that their voice goes to the same places. */
export function useHasAgreedToDictation(userId: string): boolean {
  const forDictation = usePreference('agreedToDictation');
  const forCalls = usePreference('agreedToCalls');
  return forDictation.includes(userId) || forCalls.includes(userId);
}

export function agreeToDictation(userId: string): void {
  setPreference('agreedToDictation', [...readPreference('agreedToDictation'), userId]);
}

export function applyTheme(): void {
  Uniwind.setTheme(preferences.theme);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
