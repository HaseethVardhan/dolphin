import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { Message } from '@/lib/message';
import '@/lib/web-crypto';

const supabaseUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim();
const supabasePublishableKey = (process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

export const authRedirectScheme =
  (process.env.EXPO_PUBLIC_AUTH_REDIRECT_SCHEME ?? '').trim() || 'dolphin';

export const isSupabaseConfigured =
  supabaseUrl.length > 0 && supabasePublishableKey.length > 0;

export const supabaseConfigError: Message | null = isSupabaseConfigured
  ? null
  : {
      title: 'Sign-in is not set up',
      advice:
        'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in dolphin-app/.env.',
    };

const SECURE_STORE_CHUNK_SIZE = 1900;

function getChunkCountKey(key: string): string {
  return `${key}.__chunks`;
}

async function deleteSecureStoreChunks(key: string): Promise<void> {
  const countRaw = await SecureStore.getItemAsync(getChunkCountKey(key));
  const count = countRaw ? Number.parseInt(countRaw, 10) : 0;

  if (Number.isFinite(count) && count > 0) {
    await Promise.all(
      Array.from({ length: count }, (_, index) =>
        SecureStore.deleteItemAsync(`${key}.__${index}`),
      ),
    );
  }

  await SecureStore.deleteItemAsync(getChunkCountKey(key));
}

export const authStorage = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      try {
        return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
      } catch {
        return null;
      }
    }

    const countRaw = await SecureStore.getItemAsync(getChunkCountKey(key));
    const count = countRaw ? Number.parseInt(countRaw, 10) : 0;

    if (Number.isFinite(count) && count > 0) {
      const chunks = await Promise.all(
        Array.from({ length: count }, (_, index) =>
          SecureStore.getItemAsync(`${key}.__${index}`),
        ),
      );
      if (chunks.some((chunk) => chunk === null)) {
        return null;
      }
      return chunks.join('');
    }

    return SecureStore.getItemAsync(key);
  },
  setItem: async (key: string, value: string): Promise<void> => {
    if (Platform.OS === 'web') {
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(key, value);
        }
      } catch {
        // Ignore storage errors on web
      }
      return;
    }

    await deleteSecureStoreChunks(key);

    if (value.length <= SECURE_STORE_CHUNK_SIZE) {
      await SecureStore.setItemAsync(key, value);
      return;
    }

    await SecureStore.deleteItemAsync(key);
    const chunks: string[] = [];
    for (let i = 0; i < value.length; i += SECURE_STORE_CHUNK_SIZE) {
      chunks.push(value.slice(i, i + SECURE_STORE_CHUNK_SIZE));
    }

    await Promise.all(
      chunks.map((chunk, index) => SecureStore.setItemAsync(`${key}.__${index}`, chunk)),
    );
    await SecureStore.setItemAsync(getChunkCountKey(key), String(chunks.length));
  },
  removeItem: async (key: string): Promise<void> => {
    if (Platform.OS === 'web') {
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(key);
        }
      } catch {
        // Ignore storage errors on web
      }
      return;
    }

    await deleteSecureStoreChunks(key);
    await SecureStore.deleteItemAsync(key);
  },
};

/** The name Supabase would give it by itself. Another one would sign everyone out. */
const sessionKey = isSupabaseConfigured
  ? `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`
  : '';

/**
 * The session as this device last knew it. Supabase first renews one that has run out, and without a
 * connection it tries that for half a minute and then says that there is none.
 */
export async function readKeptSession(): Promise<Session | null> {
  try {
    const session = JSON.parse((await authStorage.getItem(sessionKey)) ?? 'null') as Session | null;
    return session?.user?.id ? session : null;
  } catch {
    return null;
  }
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        storage: authStorage,
        storageKey: sessionKey,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'pkce',
        experimental: { appendPkceFlowIdToRedirects: true },
      },
    })
  : null;

export function requireSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error('Supabase is not configured. Check your environment variables.');
  }
  return supabase;
}

export async function isGoogleSignInEnabled(): Promise<boolean> {
  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: supabasePublishableKey },
    });
    const settings = await response.json();
    return settings.external?.google !== false;
  } catch {
    return true;
  }
}
