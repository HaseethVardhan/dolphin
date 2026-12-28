import type { Message } from '@/lib/message';

let farewell: Message | undefined;

/** What the sign-in screen says once to whoever has just deleted everything and is signed out by that. */
export function sayFarewell(message: Message): void {
  farewell = message;
}

export function takeFarewell(): Message | undefined {
  const message = farewell;
  farewell = undefined;
  return message;
}
