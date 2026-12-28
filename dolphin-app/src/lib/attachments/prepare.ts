import { File, FileMode } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import type { PickedFile, PreparedFile } from '@/lib/attachments/draft';
import { LONGEST_SIDE, PHOTO_QUALITY } from '@/lib/attachments/file-kind';
import type { FileKind } from '@/lib/chat/types';

/** Every photo becomes a JPEG without the place where it was taken, whatever the phone made it as. */
export async function prepareFile(
  { name, source }: PickedFile,
  kind: FileKind,
): Promise<PreparedFile> {
  const uri = String(source);
  if (kind !== 'image') {
    const body = new File(uri);
    return { body, name, uri, width: null, height: null, start: await startOf(body) };
  }

  const context = ImageManipulator.manipulate(uri, {
    maxWidth: LONGEST_SIDE,
    maxHeight: LONGEST_SIDE,
  });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY });
  context.release();
  image.release();
  const { width, height } = saved;
  return { body: new File(saved.uri), name, uri: saved.uri, width, height, start: null };
}

/** Without loading the rest of it, which can be 20 MB. Null when that does not work: the server looks at it too. */
async function startOf(file: File): Promise<Uint8Array | null> {
  try {
    const handle = file.open(FileMode.ReadOnly);
    try {
      return await handle.readBytes(4);
    } finally {
      handle.close();
    }
  } catch {
    return null;
  }
}

/** What was kept only to show it. The system empties the folder it is in. */
export function forgetUri(_uri: string): void {}
