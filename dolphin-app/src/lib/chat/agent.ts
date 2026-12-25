import { fetch } from 'expo/fetch';

import { apiBaseUrl } from '@/lib/api';
import type { ChatEvent, HistoryMessage } from '@/lib/chat/types';
import type { Message } from '@/lib/message';
import { requireSupabaseClient } from '@/lib/supabase';

type ServerEvent =
  | { type: 'text'; text: string }
  | { type: 'tool-started'; id: string; tool: string }
  | { type: 'tool-finished'; id: string }
  | { type: 'tool-failed'; id: string }
  | { type: 'finished' }
  | { type: 'failed' };

interface StreamReplyInput {
  history: HistoryMessage[];
  signal: AbortSignal;
  onEvent: (event: ChatEvent) => void;
}

const MAX_HISTORY = 40;

const TOOL_LABELS: Record<string, { running: string; done: string; failed: string }> = {
  getCurrentTime: {
    running: 'Checking the time',
    done: 'Checked the time',
    failed: 'Could not check the time',
  },
};
const OTHER_TOOL = { running: 'Using a tool', done: 'Used a tool', failed: 'A tool did not work' };

const UNREACHABLE: Message = {
  title: 'Dolphin could not be reached',
  advice: 'Check your connection. Your message is still here.',
};
const SIGNED_OUT: Message = {
  title: 'You were signed out',
  advice: 'Sign out from the account menu, then sign in again.',
};
const NO_REPLY: Message = {
  title: 'The reply did not come through',
  advice: 'Your message is still here.',
};

export async function streamReply({ history, signal, onEvent }: StreamReplyInput): Promise<void> {
  const fail = (message: Message) => onEvent({ type: 'failed', message });

  try {
    const { data } = await requireSupabaseClient().auth.getSession();
    if (!data.session) return fail(SIGNED_OUT);

    const response = await fetch(`${apiBaseUrl}/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messages: history.slice(-MAX_HISTORY) }),
      signal,
    });
    if (response.status === 401) return fail(SIGNED_OUT);
    if (!response.ok || !response.body) return fail(NO_REPLY);

    const tools = new Map<string, string>();
    let isComplete = false;

    for await (const event of readEvents(response.body)) {
      switch (event.type) {
        case 'text':
          onEvent(event);
          break;
        case 'tool-started':
          tools.set(event.id, event.tool);
          onEvent({ type: 'step-started', id: event.id, label: labelsFor(event.tool).running });
          break;
        case 'tool-finished':
        case 'tool-failed': {
          const status = event.type === 'tool-finished' ? 'done' : 'failed';
          const label = labelsFor(tools.get(event.id))[status];
          onEvent({ type: 'step-ended', id: event.id, label, status });
          break;
        }
        case 'finished':
          isComplete = true;
          onEvent(event);
          break;
        case 'failed':
          return fail(NO_REPLY);
      }
    }

    if (!isComplete) fail(NO_REPLY);
  } catch {
    fail(UNREACHABLE);
  }
}

function labelsFor(tool: string | undefined) {
  return TOOL_LABELS[tool ?? ''] ?? OTHER_TOOL;
}

async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ServerEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) return;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      if (line) yield JSON.parse(line);
    }
  }
}
