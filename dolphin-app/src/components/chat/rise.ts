/** How a sent message comes into the chat, and how it looks there. The same in the apps and on the web. */

/** How big it is when it leaves. It grows out of the corner where the send button is. */
export const START_SCALE = 0.6;
/** Starts softly and comes to rest without a swing, as something with a little weight does. */
export const RISE = { duration: 680, damping: 0.92 };
export const FADE_MS = 200;

export const BUBBLE = 'rounded-[20px] bg-accent';
export const BUBBLE_PLACE = 'sent-place max-w-[82%] self-end';

/** What Dolphin says stands on the other side. The `-place` classes are in `global.css`. */
export const REPLY_BUBBLE = 'rounded-[20px] border border-border bg-card web:transition-[border-radius] web:duration-200';
export const REPLY_PLACE = 'reply-place max-w-[88%] self-start';
export const CARD_PLACE = 'reply-card reply-place max-w-full self-start';
