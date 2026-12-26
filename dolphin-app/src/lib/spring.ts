const COUNT = 32;

/**
 * The way of a spring from 0 to 1, as points at even times, for `linear()`. A damping of 1 only just
 * does not swing past its end, and lower values swing further.
 */
export function springPoints(damping: number): number[] {
  // By the end of its time the spring has come to rest to within a thousandth.
  const speed = Math.log(1000) / damping;
  const swing = speed * Math.sqrt(1 - damping * damping);

  return Array.from({ length: COUNT + 1 }, (_, index) => {
    if (index === COUNT) return 1;
    const time = index / COUNT;
    const rest =
      Math.cos(swing * time) + ((damping * speed) / swing) * Math.sin(swing * time);
    return Math.round((1 - Math.exp(-damping * speed * time) * rest) * 1000) / 1000;
  });
}
