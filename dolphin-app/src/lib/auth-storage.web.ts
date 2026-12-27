import { forget, keep, readKept } from '@/lib/kept-texts';

/** Where the session is kept, for as long as the user is signed in. */
export function createAuthStorage(_sessionKey: string) {
  return {
    getItem: async (key: string) => readKept(key),
    setItem: async (key: string, value: string) => keep(key, value),
    removeItem: async (key: string) => forget(key),
  };
}
