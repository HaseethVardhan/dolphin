const DEAF_AFTER_MS = 6_000;

/**
 * Notices a microphone that gives nothing: one that is off, broken, or taken by another app. Devices give no error
 * then, only silence or nothing at all, and the call goes on as if nobody spoke.
 */
export function watchForSound(onDeaf: (isDeaf: boolean) => void) {
  let isDeaf = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const say = (next: boolean) => {
    if (isDeaf === next) return;
    isDeaf = next;
    onDeaf(next);
  };
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => say(true), DEAF_AFTER_MS);
  };
  wait();
  return {
    /** For each piece of sound. Even a quiet room is never all zeros. */
    hear: (isSilent: boolean) => {
      if (isSilent) return;
      wait();
      say(false);
    },
    stop: () => clearTimeout(timer),
  };
}
