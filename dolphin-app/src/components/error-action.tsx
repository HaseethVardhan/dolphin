import { Button } from '@/components/ui/button';
import type { Message } from '@/lib/message';
import { useAuth } from '@/providers/auth-provider';

/** What helps after something went wrong: to sign in again when the session is over, or to try again. */
export function ErrorAction({ message, onRetry }: { message: Message; onRetry?: () => void }) {
  const { signOut } = useAuth();
  // The login shows once the session is gone from here too.
  if (message.isSignedOut) return <Button title="Sign in" variant="primary" onPress={() => void signOut()} />;
  return onRetry ? <Button title="Try again" icon="retry" onPress={onRetry} /> : null;
}
