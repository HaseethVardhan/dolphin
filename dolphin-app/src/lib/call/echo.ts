/** The first version of Chrome that says whether the device can take all sound out. */
const SAYS_SO_SINCE = 141;

/**
 * Whether Dolphin's voice stays in what this browser hears. Chrome on Android cannot take out what a page plays, only
 * the voice of a person in a video call. It leaves that to the phone, and some cheap ones cannot do it. It still says
 * that it cancels echo then, but `all` is missing in what it can do.
 */
export function hearsItself(
  track: Pick<MediaStreamTrack, 'getSettings'> & Partial<Pick<MediaStreamTrack, 'getCapabilities'>>,
  userAgent: string,
): boolean {
  if (track.getSettings().echoCancellation === false) return true;
  const version = Number(/Android.*\bChrome\/(\d+)/.exec(userAgent)?.[1] ?? 0);
  const ways = track.getCapabilities?.().echoCancellation;
  return version >= SAYS_SO_SINCE && ways !== undefined && !ways.includes('all');
}
