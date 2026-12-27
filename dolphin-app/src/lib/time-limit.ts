/**
 * Neither a phone nor Supabase ever gives up on a request that gets no answer, so everything that waits for one needs
 * an end of its own. Aborts when the caller does, or when `extend` is not called in time.
 */
export function watchSilence(signal: AbortSignal | undefined, firstMs: number) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  let hasExpired = false;
  const expire = () => {
    hasExpired = true;
    abort();
  };
  let timer = setTimeout(expire, firstMs);
  signal?.addEventListener('abort', abort);
  if (signal?.aborted) abort();

  return {
    signal: controller.signal,
    extend: (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(expire, ms);
    },
    hasExpired: () => hasExpired,
    end: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      controller.abort();
    },
  };
}

/** For work that takes no signal: it goes on, and only the waiting for it ends. */
export function untilAborted<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('Took too long'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort);
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
