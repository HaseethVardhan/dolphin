interface SmallStore {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
}

/** Some versions of iOS refuse more in one place, counted in bytes. */
const MOST_BYTES = 1_900;

/**
 * Keeps texts of any length in a store that takes only short ones. A new text is written beside the old one, which counts
 * until all of the new one is there. So the app can be closed at any moment, and nobody finds half of it or nothing.
 */
export function keptInParts(store: SmallStore) {
  let turn: Promise<unknown> = Promise.resolve();

  /** One after the other: a session is read while a new one is written. */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = turn.then(work);
    turn = next.catch(() => {});
    return next;
  }

  /** Which of the two places the text is in, and in how many parts. */
  async function headOf(key: string): Promise<{ place: 'a' | 'b'; count: number } | null> {
    const [place, count] = ((await store.getItemAsync(`${key}.head`)) ?? '').split(':');
    return place === 'a' || place === 'b' ? { place, count: Number(count) } : null;
  }

  async function readParts(names: string[]): Promise<string | null> {
    const parts = await Promise.all(names.map((name) => store.getItemAsync(name)));
    return parts.includes(null) ? null : parts.join('');
  }

  /** As versions before this one kept it. */
  async function formerNames(key: string): Promise<string[]> {
    const count = Number(await store.getItemAsync(`${key}.__chunks`));
    return count > 0 ? namesOf(`${key}.__`, count) : [key];
  }

  async function forgetFormer(key: string): Promise<void> {
    const names = await formerNames(key);
    await Promise.all([...names, `${key}.__chunks`].map((name) => store.deleteItemAsync(name)));
  }

  return {
    getItem: (key: string) =>
      inTurn(async () => {
        const head = await headOf(key);
        return readParts(head ? namesOf(`${key}.${head.place}`, head.count) : await formerNames(key));
      }),
    setItem: (key: string, value: string) =>
      inTurn(async () => {
        const before = await headOf(key);
        const place = before?.place === 'a' ? 'b' : 'a';
        const parts = partsOf(value);
        await Promise.all(parts.map((part, index) => store.setItemAsync(`${key}.${place}${index}`, part)));
        await store.setItemAsync(`${key}.head`, `${place}:${parts.length}`);
        if (!before) return forgetFormer(key);
        const old = namesOf(`${key}.${before.place}`, before.count);
        await Promise.all(old.map((name) => store.deleteItemAsync(name)));
      }),
    removeItem: (key: string) =>
      inTurn(async () => {
        // First, or it would count again without a head.
        await forgetFormer(key);
        const head = await headOf(key);
        if (!head) return;
        await store.deleteItemAsync(`${key}.head`);
        const names = namesOf(`${key}.${head.place}`, head.count);
        await Promise.all(names.map((name) => store.deleteItemAsync(name)));
      }),
    /** Whether this version has written it. */
    isNew: (key: string) => inTurn(async () => (await headOf(key)) !== null),
  };
}

function namesOf(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${start}${index}`);
}

/** Never in the middle of a letter. One in Hindi takes three bytes, and an emoji four. */
function partsOf(value: string): string[] {
  const parts: string[] = [];
  let part = '';
  let bytes = 0;
  for (const letter of value) {
    const code = letter.codePointAt(0) ?? 0;
    const size = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    if (bytes + size > MOST_BYTES) {
      parts.push(part);
      part = '';
      bytes = 0;
    }
    part += letter;
    bytes += size;
  }
  return [...parts, part];
}
