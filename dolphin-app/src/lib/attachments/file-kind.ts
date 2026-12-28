import type { FileKind } from '@/lib/chat/types';

/** The server takes the same. */
export const MOST_FILES = 10;
export const MOST_BYTES = 20 * 1024 * 1024;
/** In pixels. Enough to read a page of small print, and a tenth of what a camera makes. */
export const LONGEST_SIDE = 2048;
export const PHOTO_QUALITY = 0.85;

export const WHAT_CAN_BE_READ =
  'Dolphin reads photos, PDFs, Word, Excel, PowerPoint and text files.';

const KINDS: [ending: RegExp, kind: FileKind][] = [
  [/\.(?:jpe?g|png|webp|gif|bmp|heic|heif|avif|tiff?)$/i, 'image'],
  [/\.pdf$/i, 'pdf'],
  // Many banks send tables of text that are called .xls, so what is in an old file decides. See `isOldOffice`.
  [/\.docx?$/i, 'document'],
  [/\.xlsx?$/i, 'spreadsheet'],
  [/\.pptx?$/i, 'slides'],
];
const OLD_OFFICE = /\.(?:doc|xls|ppt)$/i;
const FROM_APPLE = /\.(?:pages|numbers|key)$/i;
const SOUND_OR_VIDEO = /\.(?:mp[34]|m4[av]|mov|avi|mkv|webm|wav|aac|ogg|flac)$/i;
const OTHERS = /\.(?:zip|rar|7z|t?gz|dmg|exe|apk|ipa|iso|psd)$/i;

/** The server would refuse these too, but only after the user has waited for all of it to go there. */
function isUnreadable(name: string, type: string): boolean {
  if (/^(?:video|audio)\//.test(type)) return true;
  return [FROM_APPLE, SOUND_OR_VIDEO, OTHERS].some((ending) => ending.test(name)) && !/^(?:image|text)\//.test(type);
}

/** Null when Dolphin cannot read it. What it calls text can still be something else, and the server finds out. */
export function guessKind(name: string, type: string): FileKind | null {
  if (isUnreadable(name, type)) return null;
  const isImage = type.startsWith('image/') && type !== 'image/svg+xml';
  if (isImage) return 'image';
  return KINDS.find(([ending]) => ending.test(name))?.[1] ?? 'text';
}

/** What to do about a file that cannot be read. */
export function adviceAbout(name: string, type: string): string {
  if (/^(?:video|audio)\//.test(type) || SOUND_OR_VIDEO.test(name)) return 'Dolphin cannot listen to or watch files yet.';
  if (FROM_APPLE.test(name)) return 'Export it as a PDF, then try again.';
  return WHAT_CAN_BE_READ;
}

/**
 * Word, Excel and PowerPoint from before 2007, and newer files with a password, which are wrapped in the same way. Dolphin
 * can read neither. `start` is how the file begins.
 */
export function isOldOffice(start: Uint8Array): boolean {
  return [0xd0, 0xcf, 0x11, 0xe0].every((byte, index) => start[index] === byte);
}

export function adviceForOldOffice(name: string): string {
  return OLD_OFFICE.test(name)
    ? 'is in an old format. Save it as .docx, .xlsx, .pptx or PDF, then try again.'
    : 'has a password. Save a copy without one, then try again.';
}

const NAMES: Record<FileKind, string> = {
  image: 'Photo',
  pdf: 'PDF',
  document: 'Word',
  spreadsheet: 'Excel',
  slides: 'PowerPoint',
  text: 'Text',
};

/** Such as "PDF, 1.2 MB". */
export function aboutFile({ kind, size }: { kind: FileKind; size: number }): string {
  return `${NAMES[kind]}, ${sizeLabel(size)}`;
}

function sizeLabel(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / 1024));
  if (kilobytes < 1000) return `${kilobytes} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
}
