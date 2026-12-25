/// <reference types="node" />

import assert from 'node:assert/strict';
import { it } from 'node:test';

import { ChatError } from '@/lib/chat/errors';
import { followReply, type FollowEvent } from '@/lib/chat/follow';
import type { AssistantMessage, ReplyEvent } from '@/lib/chat/types';

// In a file of its own: what one stream teaches us about the network is kept for the next.
it('asks for the reply instead when a host holds streams back', { timeout: 5_000 }, async () => {
  const reply = (status: AssistantMessage['status'], text: string) =>
    ({ id: 'r', role: 'assistant', status, text }) as AssistantMessage;
  const answers = [reply('working', 'One'), reply('working', 'One, two'), reply('finished', 'One, two, three')];
  let streams = 0;
  const api = {
    async *stream(): AsyncGenerator<ReplyEvent> {
      streams += 1;
      throw new ChatError('held-back');
    },
    read: async () => answers.shift() ?? assert.fail('asked too often'),
  };

  const events: FollowEvent[] = [];
  for await (const event of followReply(api, 'r', new AbortController().signal)) events.push(event);

  assert.deepEqual(
    events.map((event) => event.type === 'reply' && event.reply.text),
    ['One', 'One, two', 'One, two, three'],
  );
  assert.equal(streams, 1);
});
