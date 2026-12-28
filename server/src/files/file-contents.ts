/**
 * What is in a file, in words, or why Dolphin cannot know it. A problem with a `day` is only one on that day: the user had
 * no scanned pages left, and the file is opened again on the next.
 */
export type FileContents = { text: string } | { problem: string; day?: string };

/** About as much as the model gets to see of one file. It is kept with the message, so it should not be more. */
export const LONGEST_TEXT = 150_000;
export const CUT_SHORT = "[The file goes on, but only this much of it could be opened. Say so when it matters.]";

const EMPTY = "There is no text in it.";
export const DAMAGED = "It is damaged and could not be opened.";
export const TOO_MUCH = "There is too much in it to open.";

export function toContents(text: string): FileContents {
  // Runs of empty lines and spaces mean nothing, and the model would have to read them all.
  // Only looked at from where a run begins, or a long one inside a line would take minutes.
  const tidy = text.replace(/(?<![^\S\n])[^\S\n]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  if (!tidy) return { problem: EMPTY };
  return { text: tidy.length > LONGEST_TEXT ? `${tidy.slice(0, LONGEST_TEXT)}\n${CUT_SHORT}` : tidy };
}

/** So that Dolphin can say where something stands, and knows which pages it has not seen. */
export function numbered(pages: string[]): string {
  return pages
    .map((text, index) => `[Page ${index + 1}]\n${text.trim() || "(There is no text on this page. It may be a picture.)"}`)
    .join("\n\n");
}
