import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { CallNews } from '@/components/call/call-news';
import { openAudio } from '@/lib/call/audio';
import { inTurn } from '@/lib/call/in-turn';
import { stopSample } from '@/lib/call/sample';
import { CallSession, type CallState } from '@/lib/call/session';
import { stopDictation } from '@/lib/dictation/session';
import { openLine, tokenOf } from '@/lib/open-line';
import { agreeToCalls, readPreference, useHasAgreedToCalls, usePreference } from '@/lib/preferences';
import { createUuid } from '@/lib/uuid';
import { useRefreshChat } from '@/providers/chat-provider';
import { type CallCard, useCallCard } from '@/hooks/use-call-card';

interface Call {
  session: CallSession;
  /** The user has not agreed yet to where their voice goes. */
  isAsking: boolean;
  /** The user is choosing a voice during the call. */
  isTuning: boolean;
  setIsTuning: (isTuning: boolean) => void;
  call: () => void;
  agree: () => void;
  /** Puts away the question, or what went wrong. */
  dismiss: () => void;
  /** Something that Dolphin asks for during the call, or what came of it. */
  card: CallCard | null;
}

const CallContext = createContext<Call | null>(null);

/** Holds the call for every screen. */
export function CallProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const refreshChat = useRefreshChat();
  const [session] = useState(
    () =>
      new CallSession({
        openAudio: (handlers) => inTurn(() => openAudio(handlers, 'call')),
        openLine: () => openLine('/calls'),
        getToken: (wasRefused) => tokenOf(userId, wasRefused),
        createId: createUuid,
        getVoice: () => ({ voice: readPreference('voice'), pace: readPreference('callPace') }),
        onChatChange: refreshChat,
      }),
  );
  const hasAgreed = useHasAgreedToCalls(userId);
  const [isAsking, setIsAsking] = useState(false);
  const [isTuning, setIsTuning] = useState(false);

  const voice = usePreference('voice');
  const pace = usePreference('callPace');
  // The first time it only is what it was.
  const heardRef = useRef(`${voice} ${pace}`);
  useEffect(() => {
    const next = `${voice} ${pace}`;
    if (heardRef.current !== next) session.changeVoice();
    heardRef.current = next;
  }, [pace, session, voice]);

  // Signing out ends the call too.
  useEffect(() => () => session.hangUp(), [session]);

  const card = useCallCard(useIsOn(session));
  // A new question comes before picking a voice, and the user can go back to that.
  const askedId = card?.is === 'asking' ? card.approval.id : null;
  const [lastAskedId, setLastAskedId] = useState(askedId);
  if (askedId !== lastAskedId) {
    setLastAskedId(askedId);
    if (askedId) setIsTuning(false);
  }

  const start = useCallback(() => {
    setIsAsking(false);
    setIsTuning(false);
    stopSample();
    // It would take the microphone away again when it is done with it.
    stopDictation();
    void session.start();
  }, [session]);
  const value = useMemo(
    (): Call => ({
      session,
      isAsking,
      isTuning,
      setIsTuning,
      call: () => (hasAgreed ? start() : setIsAsking(true)),
      agree: () => {
        agreeToCalls(userId);
        start();
      },
      dismiss: () => {
        setIsAsking(false);
        session.dismiss();
      },
      card,
    }),
    [card, hasAgreed, isAsking, isTuning, session, start, userId],
  );
  return (
    <CallContext.Provider value={value}>
      {children}
      <CallNews session={session} />
    </CallContext.Provider>
  );
}

function useIsOn(session: CallSession): boolean {
  const getIsOn = () => {
    const state = session.getState();
    return state !== null && state.phase !== 'ended';
  };
  return useSyncExternalStore(session.subscribe, getIsOn, getIsOn);
}

/** Changes far less often than the call, which changes with every turn. */
export function useIsOnCall(): boolean {
  return useIsOn(useCallContext().session);
}

function useCallContext(): Call {
  const call = useContext(CallContext);
  if (!call) throw new Error('A call must be used within a CallProvider.');
  return call;
}

export function useCall(): Call & { state: CallState | null } {
  const call = useCallContext();
  const { subscribe, getState } = call.session;
  return { ...call, state: useSyncExternalStore(subscribe, getState, getState) };
}
