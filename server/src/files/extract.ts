import { getDocumentProxy } from "unpdf";

import { DAMAGED, type FileContents, LONGEST_TEXT, numbered, toContents, TOO_MUCH } from "./file-contents.ts";
import { decodeText, type FileKind } from "./file-kind.ts";
import { TooMuchInside, textOfDocument, textOfSlides, textOfSpreadsheet } from "./office.ts";

/** `scan`: it has this many pages, and all of them are pictures. */
export type Extracted = FileContents | { scan: number };
/** All but pictures, which only the model can look at. */
export type ReadableKind = Exclude<FileKind, "image">;

/** A page with less than this has only a page number or a stamp on it, and the rest is a picture. */
const FEW_LETTERS = 20;

const PROTECTED = "It is protected with a password, and only a copy without one can be read.";

/**
 * Takes the words out of a file. A small file can be made to take all memory or to never end, so this only runs in the
 * process of `extract.main.ts`. Import nothing here that it can do without: it starts anew for each file.
 */
export async function extract(kind: ReadableKind, bytes: Buffer): Promise<Extracted> {
  try {
    return kind === "pdf" ? await readPdf(bytes) : toContents(textOf(kind, bytes));
  } catch (error) {
    if (error instanceof TooMuchInside) return { problem: TOO_MUCH };
    return { problem: error instanceof Error && error.name === "PasswordException" ? PROTECTED : DAMAGED };
  }
}

function textOf(kind: Exclude<ReadableKind, "pdf">, bytes: Buffer): string {
  switch (kind) {
    case "document":
      return textOfDocument(bytes);
    case "spreadsheet":
      return textOfSpreadsheet(bytes);
    case "slides":
      return textOfSlides(bytes);
    case "text":
      return decodeText(bytes) ?? "";
  }
}

async function readPdf(bytes: Buffer): Promise<Extracted> {
  // It takes over the memory it is given.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const pages: string[] = [];
  let length = 0;
  for (let number = 1; number <= pdf.numPages && length < LONGEST_TEXT; number += 1) {
    const page = await pdf.getPage(number);
    const { items } = await page.getTextContent();
    const text = items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("");
    page.cleanup();
    pages.push(text);
    length += text.length;
  }
  if (pages.length === 0) return { problem: DAMAGED };
  const isScan = pages.every((text) => text.replace(/\s/g, "").length < FEW_LETTERS);
  return isScan ? { scan: pdf.numPages } : toContents(numbered(pages));
}
