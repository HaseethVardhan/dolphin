import type { Href } from 'expo-router';

import { useAuth } from '@/providers/auth-provider';

/** Where the main button leads: straight to the chat for someone who is signed in. */
export function useStart(): { isSignedIn: boolean; href: Href; label: string } {
  const isSignedIn = useAuth().session !== null;
  return isSignedIn
    ? { isSignedIn, href: '/chat', label: 'Open chat' }
    : { isSignedIn, href: '/login?mode=sign-up', label: 'Start a chat' };
}
