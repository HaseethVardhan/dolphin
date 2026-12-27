/// <reference types="node" />

import Module from 'node:module';

/** What a test can do to the phone that the app believes to be on. */
interface Phone {
  os: 'ios' | 'android';
  /** What the system keeps safe, which on an iPhone outlives the app. */
  safe: Map<string, string>;
  files: Map<string, string>;
  /** Answers every request of the app. */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

/**
 * The phone that the app runs on in a test. Import this first, and what is tested with `await import()` inside of the
 * test, so that it finds these in place of the real parts of a phone.
 */
export const phone: Phone = {
  os: 'android',
  safe: new Map(),
  files: new Map(),
  fetch: () => Promise.reject(new TypeError('No connection')),
};

const later = <T>(work: () => T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(work()), 1));

class Entry {
  readonly path: string;
  constructor(...places: (string | Entry)[]) {
    this.path = places.map((place) => (typeof place === 'string' ? place : place.path)).join('/');
  }
  get name() {
    return this.path.split('/').at(-1) ?? '';
  }
}

class File extends Entry {
  get exists() {
    return phone.files.has(this.path);
  }
  create() {
    phone.files.set(this.path, '');
  }
  textSync() {
    return phone.files.get(this.path);
  }
  writeSync(text: string) {
    phone.files.set(this.path, text);
  }
  delete() {
    phone.files.delete(this.path);
  }
}

class Directory extends Entry {
  readonly exists = true;
  create() {}
  list() {
    const inside = [...phone.files.keys()].filter((path) => path.startsWith(`${this.path}/`));
    return inside.map((path) => new File(path));
  }
}

/** Only what our code uses of them. */
const parts: Record<string, object> = {
  'react-native': {
    Platform: {
      get OS() {
        return phone.os;
      },
    },
  },
  'expo-auth-session': { makeRedirectUri: ({ native }: { native: string }) => native },
  'expo-constants': { __esModule: true, default: {} },
  'expo-crypto': {},
  'expo/fetch': { fetch: (url: string, init: RequestInit) => phone.fetch(url, init) },
  'expo-secure-store': {
    getItemAsync: (key: string) => later(() => phone.safe.get(key) ?? null),
    setItemAsync: (key: string, value: string) => later(() => void phone.safe.set(key, value)),
    deleteItemAsync: (key: string) => later(() => void phone.safe.delete(key)),
  },
  'expo-file-system': { Directory, File, Paths: { document: 'document' } },
};

type Load = (name: string, ...others: unknown[]) => unknown;
const loader = Module as unknown as { _load: Load };
const load = loader._load;
loader._load = (name, ...others) => parts[name] ?? load(name, ...others);

Object.assign(globalThis, { __DEV__: false });
globalThis.fetch = (input, init) => phone.fetch(String(input), init ?? {});
process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://sign-in.example';
process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'public';
process.env.EXPO_PUBLIC_API_URL = 'https://api.example';
