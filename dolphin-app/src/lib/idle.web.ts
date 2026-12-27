let lastUsedAt = Date.now();

if (typeof window !== 'undefined') {
  const use = () => {
    lastUsedAt = Date.now();
  };
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchmove']) {
    window.addEventListener(type, use, { passive: true, capture: true });
  }
}

/** How long ago the user touched the page. A screen can stay on long after its user has left it. */
export function idleMs(): number {
  return Date.now() - lastUsedAt;
}
