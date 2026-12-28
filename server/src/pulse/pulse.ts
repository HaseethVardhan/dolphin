export const sizes = new Map<string, () => number>();
export const counts = new Map<string, number>();

/** Something whose size an operator wants to know, such as the calls that go on. */
export function watch(name: string, size: () => number): void {
  sizes.set(name, size);
}

/** Something that has just happened. The log says how often it did in the last minute. */
export function count(name: "refused" | "mistakes"): void {
  counts.set(name, (counts.get(name) ?? 0) + 1);
}
