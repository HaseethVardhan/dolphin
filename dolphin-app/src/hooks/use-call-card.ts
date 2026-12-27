import { useCallback, useEffect, useMemo, useState } from 'react';

import { pendingApprovals } from '@/lib/chat/changes';
import type { Approval, Decision } from '@/lib/chat/types';
import { useApproval, useAskingReply, useDecide } from '@/providers/chat-provider';

/** Long enough to see that it is done. After that Dolphin says it. */
const SHOW_OUTCOME_MS = 2_200;

export type CallCard =
  | { is: 'asking'; approval: Approval; more: number; decide: (decision: Decision) => void }
  /** What the user has just decided, until it is done and they have seen that. */
  | { is: 'decided'; approval: Approval };

/**
 * What the call shows of the chat. It is the same question that stands there, so it can be answered in either
 * place, or on another device.
 */
export function useCallCard(isOnCall: boolean): CallCard | null {
  const reply = useAskingReply();
  const decideIn = useDecide();
  const [decidedId, setDecidedId] = useState<string | null>(null);
  const decided = useApproval(decidedId);
  const replyId = reply?.id;
  const [asked, ...others] = reply ? pendingApprovals(reply) : [];
  const more = others.length;
  const isOver = decided !== null && decided.status !== 'pending' && decided.outcome !== 'running';

  useEffect(() => {
    if (!isOver) return;
    const timer = setTimeout(() => setDecidedId(null), SHOW_OUTCOME_MS);
    return () => clearTimeout(timer);
  }, [isOver, decidedId]);

  const decide = useCallback(
    (decision: Decision) => {
      if (!replyId || !asked) return;
      setDecidedId(asked.id);
      decideIn(replyId, asked.id, decision);
    },
    [asked, decideIn, replyId],
  );
  return useMemo(() => {
    if (!isOnCall) return null;
    if (asked?.card) return { is: 'asking', approval: asked, more, decide };
    return decided && decided.status !== 'pending' ? { is: 'decided', approval: decided } : null;
  }, [asked, decide, decided, isOnCall, more]);
}
