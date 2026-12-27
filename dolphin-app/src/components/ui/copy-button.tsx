import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';

import { IconButton } from '@/components/ui/button';

const COPIED_MS = 1500;

interface CopyButtonProps {
  /** Asked for only when it is copied. */
  getText: () => string;
  label: string;
}

export function CopyButton({ getText, label }: CopyButtonProps) {
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [isCopied]);

  return (
    <IconButton
      icon={isCopied ? 'check' : 'copy'}
      label={isCopied ? 'Copied' : label}
      size="sm"
      onPress={async () => {
        // Browsers refuse it on a page that is not safe.
        setIsCopied(await Clipboard.setStringAsync(getText()).catch(() => false));
      }}
    />
  );
}
