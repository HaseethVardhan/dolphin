import { useCallback, useEffect, useReducer, useRef } from 'react';

import { streamReply } from '@/lib/chat/agent';
import type {
  AssistantMessage,
  ChatEvent,
  ChatMessage,
  HistoryMessage,
  ResultCard,
} from '@/lib/chat/types';
import type { Message } from '@/lib/message';

const EMPTY_REPLY_ERROR: Message = {
  title: 'Dolphin had no answer',
  advice: 'Try again, or ask in other words.',
};

type ChatAction =
  | { type: 'sent'; id: string; text: string }
  | { type: 'retried'; id: string; replyId: string }
  | { type: 'streamed'; replyId: string; event: ChatEvent }
  | { type: 'stopped' }
  | { type: 'card-changed'; replyId: string; card: ResultCard };

function emptyReply(id: string): AssistantMessage {
  return {
    id,
    role: 'assistant',
    status: 'working',
    steps: [],
    text: '',
    card: null,
    error: null,
  };
}

function applyEvent(reply: AssistantMessage, event: ChatEvent): AssistantMessage {
  switch (event.type) {
    case 'step-started':
      return {
        ...reply,
        text: reply.text && `${reply.text.trimEnd()}\n\n`,
        steps: [...reply.steps, { id: event.id, label: event.label, status: 'running' }],
      };
    case 'step-ended':
      return {
        ...reply,
        steps: reply.steps.map((step) =>
          step.id === event.id ? { ...step, label: event.label, status: event.status } : step,
        ),
      };
    case 'text':
      return { ...reply, text: (reply.text + event.text).trimStart() };
    case 'card':
      return { ...reply, card: event.card };
    case 'finished':
      return reply.text
        ? { ...reply, status: 'finished' }
        : { ...reply, status: 'failed', error: EMPTY_REPLY_ERROR };
    case 'failed':
      return { ...reply, status: 'failed', error: event.message };
  }
}

function toHistory(messages: ChatMessage[]): HistoryMessage[] {
  return messages.flatMap(({ role, text }) => (text ? [{ role, content: text }] : []));
}

function updateReply(
  messages: ChatMessage[],
  replyId: string,
  update: (reply: AssistantMessage) => AssistantMessage,
): ChatMessage[] {
  return messages.map((message) =>
    message.id === replyId && message.role === 'assistant' ? update(message) : message,
  );
}

function chatReducer(messages: ChatMessage[], action: ChatAction): ChatMessage[] {
  switch (action.type) {
    case 'sent':
      return [
        ...messages,
        { id: action.id, role: 'user', text: action.text },
        emptyReply(`${action.id}-reply`),
      ];
    case 'retried':
      return updateReply(messages, action.replyId, () => emptyReply(action.id));
    case 'streamed':
      return updateReply(messages, action.replyId, (reply) => applyEvent(reply, action.event));
    case 'stopped':
      return messages.map((message) =>
        message.role === 'assistant' && message.status === 'working'
          ? { ...message, status: 'stopped' }
          : message,
      );
    case 'card-changed':
      return updateReply(messages, action.replyId, (reply) => ({
        ...reply,
        card: action.card,
      }));
  }
}

let messageCount = 0;

function createId(): string {
  messageCount += 1;
  return `message-${messageCount}`;
}

export function useChat() {
  const [messages, dispatch] = useReducer(chatReducer, []);
  const controllerRef = useRef<AbortController | null>(null);
  const messagesRef = useRef(messages);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const stop = useCallback(() => {
    controllerRef.current?.abort();
    dispatch({ type: 'stopped' });
  }, []);

  const run = useCallback((replyId: string, history: HistoryMessage[]) => {
    const controller = new AbortController();
    controllerRef.current = controller;

    streamReply({
      history,
      signal: controller.signal,
      onEvent: (event) => {
        if (!controller.signal.aborted) {
          dispatch({ type: 'streamed', replyId, event });
        }
      },
    });
  }, []);

  function send(text: string) {
    stop();
    const id = createId();
    dispatch({ type: 'sent', id, text });
    run(`${id}-reply`, [...toHistory(messages), { role: 'user', content: text }]);
  }

  const retry = useCallback(
    (replyId: string) => {
      stop();
      const id = createId();
      dispatch({ type: 'retried', id, replyId });
      const { current } = messagesRef;
      run(
        id,
        toHistory(
          current.slice(
            0,
            current.findIndex(({ id }) => id === replyId),
          ),
        ),
      );
    },
    [run, stop],
  );

  const changeCard = useCallback((replyId: string, card: ResultCard) => {
    dispatch({ type: 'card-changed', replyId, card });
  }, []);

  useEffect(() => () => controllerRef.current?.abort(), []);

  return { messages, send, stop, retry, changeCard };
}
