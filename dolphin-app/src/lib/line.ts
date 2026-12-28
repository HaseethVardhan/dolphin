/** The part of a WebSocket that a line to the server needs. */
export type Line = Pick<
  WebSocket,
  'send' | 'close' | 'onopen' | 'onmessage' | 'onclose' | 'readyState' | 'binaryType'
>;

/** A line that is up. */
export const OPEN = 1;
/** The server closes a line with these: it refuses, and says why, or nobody is signed in. */
export const REFUSED = 4000;
export const SIGNED_OUT = 4001;
