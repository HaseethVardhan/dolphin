import { Directory, File, Paths } from 'expo-file-system';

/**
 * Texts that stay on this device while the app is closed. They are in files, because what the system keeps safe is only
 * for short ones. A device that is full or broken forgets them, and nothing else goes wrong.
 */
const folder = () => new Directory(Paths.document, 'kept');

export function readKept(name: string): string | null {
  try {
    const file = new File(folder(), name);
    return file.exists ? file.textSync() : null;
  } catch {
    return null;
  }
}

export function keep(name: string, text: string): void {
  try {
    folder().create({ idempotent: true, intermediates: true });
    new File(folder(), name).writeSync(text);
  } catch (error) {
    console.warn(error);
  }
}

export function forget(name: string): void {
  try {
    const file = new File(folder(), name);
    if (file.exists) file.delete();
  } catch (error) {
    console.warn(error);
  }
}

export function namesKept(start: string): string[] {
  try {
    const all = folder().exists ? folder().list() : [];
    return all.map(({ name }) => name).filter((name) => name.startsWith(start));
  } catch {
    return [];
  }
}
