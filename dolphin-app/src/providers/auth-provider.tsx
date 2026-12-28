import { isAuthRetryableFetchError, type Session, type User } from '@supabase/supabase-js';
import * as WebBrowser from 'expo-web-browser';
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { getDeviceTimezone, syncUserProfile } from '@/lib/api';
import {
  attempt,
  type AuthActionResult,
  EMAIL_TAKEN_MESSAGE,
  emailCooldownMessage,
} from '@/lib/auth-errors';
import { authRedirectUrl, completeAuthRedirect } from '@/lib/auth-redirect';
import { forgetAllKept } from '@/lib/chat/kept';
import type { Message } from '@/lib/message';
import { clearShown, unregister } from '@/lib/notifications/device';
import { setPreference } from '@/lib/preferences';
import {
  authStorage,
  isGoogleSignInEnabled,
  isSupabaseConfigured,
  readKeptSession,
  requireSupabaseClient,
  supabase,
  supabaseConfigError,
} from '@/lib/supabase';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  isLoading: boolean;
  needsNewPassword: boolean;
  isConfigured: boolean;
  configError: Message | null;
  signInWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  signUpWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  signInWithGoogle: () => Promise<AuthActionResult>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  updatePassword: (password: string) => Promise<AuthActionResult>;
  signOut: () => Promise<AuthActionResult>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const REPEAT_SIGN_UP_GAP_MS = 10_000;
const RESET_COOLDOWN_MS = 60_000;
const NEEDS_NEW_PASSWORD_KEY = 'dolphin-needs-new-password';

function isRepeatSignUp(user: User): boolean {
  const sentAt = Date.parse(user.confirmation_sent_at ?? user.created_at);
  return sentAt - Date.parse(user.created_at) > REPEAT_SIGN_UP_GAP_MS;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [needsNewPassword, setNeedsNewPassword] = useState(false);
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  /** Who the server knows, and in which time zone. */
  const syncedRef = useRef<string | null>(null);
  const lastResetRef = useRef({ email: '', sentAt: 0 });

  useEffect(() => {
    const userId = session?.user?.id ?? null;
    const accessToken = session?.access_token ?? null;

    if (!userId || !accessToken) {
      syncedRef.current = null;
      return;
    }

    let cancelled = false;
    const sync = () => {
      const current = `${userId} ${getDeviceTimezone()}`;
      if (syncedRef.current === current) return;
      syncUserProfile(accessToken)
        .then(() => {
          if (!cancelled) syncedRef.current = current;
        })
        .catch((error) => {
          if (!cancelled) {
            console.warn(
              '[Auth] Could not sync user profile with backend:',
              error instanceof Error ? error.message : error,
            );
          }
        });
    };
    sync();
    // A phone keeps the app open for the length of a flight, and reminders go by the clock where the user is.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });

    return () => {
      cancelled = true;
      appState.remove();
    };
  }, [session?.user?.id, session?.access_token]);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    const client = supabase;
    let isMounted = true;

    Promise.all([readKeptSession(), authStorage.getItem(NEEDS_NEW_PASSWORD_KEY)])
      .then(async ([kept, needsNewPasswordFlag]) => {
        if (isMounted && kept) {
          if (needsNewPasswordFlag) {
            setNeedsNewPassword(true);
          }
          setSession(kept);
          setIsLoading(false);
        }
        const { data, error } = await client.auth.getSession();
        // Without a connection the user stays signed in, and the screens say what is wrong.
        if (isMounted && !(kept && isAuthRetryableFetchError(error))) {
          setSession(data.session ?? null);
          setIsLoading(false);
        }
      })
      .catch(() => {
        // The phone could not read what it keeps, as before it was unlocked for the first time. That ends no session.
        if (isMounted) setIsLoading(false);
      });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, nextSession) => {
      // `getSession` above says more: why there is none.
      if (isMounted && event !== 'INITIAL_SESSION') {
        if (event === 'PASSWORD_RECOVERY') {
          setNeedsNewPassword(true);
          authStorage.setItem(NEEDS_NEW_PASSWORD_KEY, 'true').catch(() => {});
        } else if (event === 'USER_UPDATED' || event === 'SIGNED_OUT') {
          setNeedsNewPassword(false);
          authStorage.removeItem(NEEDS_NEW_PASSWORD_KEY).catch(() => {});
        }
        // Also when the server ended it: what is meant for them is not for whoever has the device now.
        if (event === 'SIGNED_OUT') {
          void unregister();
          clearShown().catch(console.warn);
          forgetAllKept();
          setPreference('welcomed', null);
        }
        setSession(nextSession);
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

  function signInWithEmail(email: string, password: string) {
    return attempt(async () => {
      const { auth } = requireSupabaseClient();
      const { error } = await auth.signInWithPassword({ email, password });

      if (error?.code === 'email_not_confirmed') {
        const { error: resendError } = await auth.resend({
          type: 'signup',
          email,
          options: { emailRedirectTo: authRedirectUrl },
        });
        return {
          error: {
            title: 'Confirm your email first',
            advice: resendError
              ? 'Open the link we sent to your inbox.'
              : `We sent a new link to ${email}.`,
          },
        };
      }

      if (error) throw error;
      return { error: null };
    });
  }

  function signUpWithEmail(email: string, password: string) {
    return attempt(async () => {
      const { data, error } = await requireSupabaseClient().auth.signUp({
        email,
        password,
        options: { emailRedirectTo: authRedirectUrl },
      });

      if (error) throw error;
      if (data.session || !data.user) {
        return { error: null };
      }
      if (data.user.identities?.length === 0) {
        return { error: EMAIL_TAKEN_MESSAGE };
      }
      return {
        error: null,
        notice: isRepeatSignUp(data.user)
          ? {
              title: 'You already signed up with this email',
              advice: `Your first password still applies. We sent a new link to ${email}.`,
            }
          : { title: 'Account created', advice: `Open the link we sent to ${email} to confirm it.` },
      };
    });
  }

  function signInWithGoogle() {
    return attempt(async () => {
      const { auth } = requireSupabaseClient();
      if (!(await isGoogleSignInEnabled())) {
        return {
          error: { title: 'Google sign-in is not set up yet', advice: 'Use your email instead.' },
        };
      }

      const { data, error } = await auth.signInWithOAuth({
        provider: 'google',
        // A browser goes there itself. It would block a window of its own, because that opens too long after the press.
        options: { redirectTo: authRedirectUrl, skipBrowserRedirect: Platform.OS !== 'web' },
      });
      if (error) throw error;
      // The page is on its way, and comes back at `auth/callback`.
      if (Platform.OS === 'web') return new Promise<never>(() => {});

      const result = await WebBrowser.openAuthSessionAsync(data.url, authRedirectUrl);

      if (result.type === 'cancel' || result.type === 'dismiss') {
        return { error: null };
      }
      if (result.type !== 'success') {
        return { error: { title: 'Google sign-in did not finish', advice: 'Try again.' } };
      }
      return completeAuthRedirect(result.url);
    });
  }

  function requestPasswordReset(email: string) {
    return attempt(async () => {
      const { email: lastEmail, sentAt } = lastResetRef.current;
      const waitMs = sentAt + RESET_COOLDOWN_MS - Date.now();
      if (email === lastEmail && waitMs > 0) {
        return { error: emailCooldownMessage(Math.ceil(waitMs / 1000)) };
      }

      const { error } = await requireSupabaseClient().auth.resetPasswordForEmail(email, {
        redirectTo: authRedirectUrl,
      });
      if (error) throw error;
      lastResetRef.current = { email, sentAt: Date.now() };
      return {
        error: null,
        notice: { title: 'Check your inbox', advice: `If ${email} has an account, we sent it a link.` },
      };
    });
  }

  function updatePassword(password: string) {
    return attempt(async () => {
      const { error } = await requireSupabaseClient().auth.updateUser({ password });
      if (error) throw error;
      return { error: null };
    });
  }

  function signOut() {
    return attempt(async () => {
      await unregister(session?.user.id);
      const { error } = await requireSupabaseClient().auth.signOut({ scope: 'local' });
      if (error) throw error;
      return { error: null };
    });
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        isLoading,
        needsNewPassword,
        isConfigured: isSupabaseConfigured,
        configError: supabaseConfigError,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        requestPasswordReset,
        updatePassword,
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
