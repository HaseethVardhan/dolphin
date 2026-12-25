import type { Session, User } from '@supabase/supabase-js';
import * as AuthSession from 'expo-auth-session';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { syncUserProfile } from '@/lib/api';
import {
  authRedirectScheme,
  isSupabaseConfigured,
  requireSupabaseClient,
  supabase,
  supabaseConfigError,
} from '@/lib/supabase';

WebBrowser.maybeCompleteAuthSession();

export interface AuthActionResult {
  error: string | null;
  requiresEmailConfirmation?: boolean;
  cancelled?: boolean;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  isLoading: boolean;
  isConfigured: boolean;
  configError: string | null;
  signInWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  signUpWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  signInWithGoogle: () => Promise<AuthActionResult>;
  signOut: () => Promise<AuthActionResult>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function parseOAuthCallbackParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};

  const parsed = Linking.parse(url);
  if (parsed.queryParams) {
    for (const [key, value] of Object.entries(parsed.queryParams)) {
      if (typeof value === 'string') {
        params[key] = value;
      }
    }
  }

  const hashIndex = url.indexOf('#');
  if (hashIndex !== -1) {
    const hashParams = new URLSearchParams(url.slice(hashIndex + 1));
    hashParams.forEach((value, key) => {
      params[key] = value;
    });
  }

  return params;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const syncedUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    const userId = session?.user?.id ?? null;
    const accessToken = session?.access_token ?? null;

    if (!userId || !accessToken) {
      syncedUserIdRef.current = null;
      return;
    }

    if (syncedUserIdRef.current === userId) {
      return;
    }

    let cancelled = false;

    syncUserProfile(accessToken)
      .then(() => {
        if (!cancelled) {
          syncedUserIdRef.current = userId;
        }
      })
      .catch((error) => {
        if (!cancelled) {
          console.warn(
            '[Auth] Could not sync user profile with backend:',
            error instanceof Error ? error.message : error,
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [session?.user?.id, session?.access_token]);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    const client = supabase;
    let isMounted = true;

    client.auth
      .getSession()
      .then(({ data }) => {
        if (isMounted) {
          setSession(data.session ?? null);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (isMounted) {
          setSession(null);
          setIsLoading(false);
        }
      });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (isMounted) {
        setSession(nextSession);
        setIsLoading(false);
      }
    });

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        client.auth.startAutoRefresh();
      } else {
        client.auth.stopAutoRefresh();
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      appStateSubscription.remove();
    };
  }, []);

  async function signInWithEmail(email: string, password: string): Promise<AuthActionResult> {
    try {
      const client = requireSupabaseClient();
      const { error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        return { error: error.message };
      }

      return { error: null };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unable to sign in.',
      };
    }
  }

  async function signUpWithEmail(email: string, password: string): Promise<AuthActionResult> {
    try {
      const client = requireSupabaseClient();
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
      });

      if (error) {
        return { error: error.message };
      }

      const requiresEmailConfirmation = !data.session;
      return {
        error: null,
        requiresEmailConfirmation,
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unable to sign up.',
      };
    }
  }

  async function signInWithGoogle(): Promise<AuthActionResult> {
    try {
      const client = requireSupabaseClient();
      const redirectTo = AuthSession.makeRedirectUri({
        path: 'auth/callback',
        native: `${authRedirectScheme}://auth/callback`,
      });

      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
        },
      });

      if (error || !data.url) {
        return { error: error?.message ?? 'Unable to start Google sign-in.' };
      }

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);

      if (result.type === 'cancel' || result.type === 'dismiss') {
        return { error: null, cancelled: true };
      }

      if (result.type !== 'success' || !result.url) {
        return { error: 'Google sign-in did not complete.' };
      }

      const params = parseOAuthCallbackParams(result.url);

      if (params.error || params.error_description) {
        return {
          error: params.error_description ?? params.error ?? 'Google sign-in failed.',
        };
      }

      if (params.code) {
        const { error: exchangeError } = await client.auth.exchangeCodeForSession(params.code);
        if (exchangeError) {
          return { error: exchangeError.message };
        }
        return { error: null };
      }

      if (params.access_token && params.refresh_token) {
        const { error: sessionError } = await client.auth.setSession({
          access_token: params.access_token,
          refresh_token: params.refresh_token,
        });
        if (sessionError) {
          return { error: sessionError.message };
        }
        return { error: null };
      }

      return { error: 'No authentication tokens returned from Google sign-in.' };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unable to sign in with Google.',
      };
    }
  }

  async function signOut(): Promise<AuthActionResult> {
    try {
      const client = requireSupabaseClient();
      const { error } = await client.auth.signOut();
      if (error) {
        return { error: error.message };
      }
      return { error: null };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Unable to sign out.',
      };
    }
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        isLoading,
        isConfigured: isSupabaseConfigured,
        configError: supabaseConfigError,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        signOut,
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
