import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { keptInParts } from '@/lib/kept-in-parts';

/** A call goes on while the phone is locked, and its session has to be renewed then too. */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

/** Where the session is kept, for as long as the user is signed in. */
export function createAuthStorage(sessionKey: string) {
  const secure = keptInParts({
    getItemAsync: (key) => SecureStore.getItemAsync(key, OPTIONS),
    setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
    deleteItemAsync: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
  });
  let checked: Promise<void> | null = null;

  /**
   * On an iPhone what is kept safe outlives the app. Whoever deletes Dolphin expects to be signed out, so the session
   * that a former install has left is forgotten. A file does go with the app.
   */
  async function forgetFormerInstall(): Promise<void> {
    if (Platform.OS !== 'ios') return;
    const mark = new File(Paths.document, 'installed');
    if (mark.exists) return;
    // Without this it is from a version that made no mark yet, and its user has only updated the app.
    if (await secure.isNew(sessionKey)) await secure.removeItem(sessionKey);
    mark.create();
  }
  const ready = () => (checked ??= forgetFormerInstall().catch(console.warn));

  return {
    getItem: async (key: string) => {
      await ready();
      return secure.getItem(key);
    },
    setItem: async (key: string, value: string) => {
      await ready();
      await secure.setItem(key, value);
    },
    removeItem: secure.removeItem,
  };
}
