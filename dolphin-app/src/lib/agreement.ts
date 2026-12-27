import { useEffect, useState } from 'react';

import { authorizedJson } from '@/lib/authorized-json';

interface Agreement {
  /** They have not agreed yet. Not while that is unknown, such as without a connection. */
  isOpen: boolean;
  agree: () => void;
}

/** Whether this user has agreed to what the privacy page says. The server keeps it, so nobody is asked twice. */
export function useAgreement(userId: string): Agreement {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    let isGone = false;
    authorizedJson<{ agreedAt?: string | null }>(userId, '/auth/me').then(
      // An older server says nothing about it.
      ({ agreedAt }) => {
        if (!isGone && agreedAt === null) setIsOpen(true);
      },
      // The next start asks again.
      () => {},
    );
    return () => {
      isGone = true;
    };
  }, [userId]);

  return {
    isOpen,
    agree: () => {
      setIsOpen(false);
      authorizedJson(userId, '/auth/agree', { method: 'POST' }).catch((error) => console.warn('[Agreement]', error));
    },
  };
}
