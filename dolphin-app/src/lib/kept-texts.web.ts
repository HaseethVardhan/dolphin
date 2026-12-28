/** Texts that stay in this browser while the page is closed. One that blocks its storage, or has it full, forgets them. */
function inStorage<T>(work: (storage: Storage) => T, otherwise: T): T {
  try {
    return typeof window === 'undefined' ? otherwise : work(window.localStorage);
  } catch {
    return otherwise;
  }
}

export function readKept(name: string): string | null {
  return inStorage((storage) => storage.getItem(name), null);
}

export function keep(name: string, text: string): void {
  inStorage((storage) => storage.setItem(name, text), undefined);
}

export function forget(name: string): void {
  inStorage((storage) => storage.removeItem(name), undefined);
}

export function namesKept(start: string): string[] {
  return inStorage((storage) => Object.keys(storage).filter((name) => name.startsWith(start)), []);
}
