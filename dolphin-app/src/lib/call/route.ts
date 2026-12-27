interface Device {
  /** As the library calls it. */
  category: string;
}

const LOUDSPEAKER = 'Built-in Speaker';
const WIRED = /^(Wired|USB)/;
/** 23 is a hearing aid. */
const WIRELESS = /^(Bluetooth SCO|Bluetooth LE Headset|Other \(23\))/;

/**
 * What to ask Android for, so that Dolphin is not heard through the small speaker at the ear, as a phone call is.
 * Null when it is right already, and with a wireless headset: the library goes there by itself, and to ask for
 * something else would take that back.
 */
export function routeFor(outputs: Device[], current: Device | null): 'speaker' | 'systemDefault' | null {
  const has = (kind: RegExp) => outputs.some(({ category }) => kind.test(category));
  const isLoud = current?.category === LOUDSPEAKER;
  if (has(WIRELESS)) return null;
  // The system finds a headset with a wire, but not while the loudspeaker is asked for.
  if (has(WIRED)) return isLoud ? 'systemDefault' : null;
  return !isLoud && outputs.some(({ category }) => category === LOUDSPEAKER) ? 'speaker' : null;
}
