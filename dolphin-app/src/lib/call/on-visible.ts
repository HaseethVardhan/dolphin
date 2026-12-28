/** Runs it each time that the page is seen again. Gives back how to stop that. An app is no page and needs nothing. */
export function onVisible(run: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const look = () => {
    if (document.visibilityState === 'visible') run();
  };
  document.addEventListener('visibilitychange', look);
  return () => document.removeEventListener('visibilitychange', look);
}
