const ACROSS = 15;
const RADIUS = 7.2;
/** Dots in the light, and in the dark. */
const SIZES = { lit: 0.84, dark: 0.26 };

/** Every dot of the moon that is lit, or is not, as one path. `lit` is the share in the light. */
function dotsOf(lit: number, isLit: boolean): string {
  let path = '';
  for (let row = 0; row < ACROSS; row++) {
    for (let column = 0; column < ACROSS; column++) {
      const [x, y] = [column + 0.5 - ACROSS / 2, row + 0.5 - ACROSS / 2];
      if (Math.hypot(x, y) > RADIUS) continue;
      // The edge of the light is half an ellipse.
      const edge = Math.sqrt(RADIUS ** 2 - y ** 2) * (1 - 2 * lit);
      if (x > edge === isLit) path += `M${column + 0.5} ${row + 0.5}h.01`;
    }
  }
  return path;
}

/** The moon in dots, as in the scenes. It needs no script. */
export function MoonPhase({ lit, className }: { lit: number; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${ACROSS} ${ACROSS}`} fill="none" stroke="currentColor" strokeLinecap="round" className={className}>
      <path d={dotsOf(lit, true)} strokeWidth={SIZES.lit} />
      <path d={dotsOf(lit, false)} strokeWidth={SIZES.dark} />
    </svg>
  );
}
