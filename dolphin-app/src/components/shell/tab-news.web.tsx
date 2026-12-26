import { useEffect, useRef } from 'react';

import { useLatestEnd } from '@/providers/chat-provider';

const ANSWERED = '● Dolphin answered';

/** Says in the title of the tab that an answer came while the user was in another one. */
export function TabNews() {
  const end = useLatestEnd();
  const lastEndRef = useRef(end);
  const titleRef = useRef<string>(null);

  useEffect(() => {
    const isNew = lastEndRef.current !== undefined && !!end && end !== lastEndRef.current;
    // It is null while a reply is written, and undefined until the chat is there.
    lastEndRef.current = end || (lastEndRef.current ?? end);
    if (!isNew || !document.hidden) return;
    titleRef.current ??= document.title;
    document.title = ANSWERED;
  }, [end]);

  useEffect(() => {
    function restore() {
      if (titleRef.current === null) return;
      if (document.title === ANSWERED) document.title = titleRef.current;
      titleRef.current = null;
    }
    document.addEventListener('visibilitychange', restore);
    return () => {
      document.removeEventListener('visibilitychange', restore);
      restore();
    };
  }, []);

  return null;
}
