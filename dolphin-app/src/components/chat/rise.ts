/** How a sent message comes into the chat, and how it looks there. The same in the apps and on the web. */

/** How big it is when it leaves. It grows out of the corner where the send button is. */
export const START_SCALE = 0.6;
/** Starts softly and comes to rest without a swing, as something with a little weight does. */
export const RISE = { duration: 680, damping: 0.92 };
export const FADE_MS = 200;

export const BUBBLE = 'rounded-[20px] bg-accent';
export const BUBBLE_PLACE = 'max-w-[85%] self-end';
