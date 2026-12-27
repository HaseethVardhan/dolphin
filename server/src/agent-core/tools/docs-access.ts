import { z } from "zod";

/** The Google Docs of the user, for one reply. What the tools give the model is what these return. */
export type DocsAccess = {
  /** The account label shown to the model. */
  account: string;
  copyDocument: (input: Record<string, unknown>) => Promise<unknown>;
  createAndPopulateTable: (input: Record<string, unknown>) => Promise<unknown>;
  createDocument: (input: Record<string, unknown>) => Promise<unknown>;
  createDocumentMarkdown: (input: Record<string, unknown>) => Promise<unknown>;
  createDriveFile: (input: Record<string, unknown>) => Promise<unknown>;
  createFooter: (input: Record<string, unknown>) => Promise<unknown>;
  createFootnote: (input: Record<string, unknown>) => Promise<unknown>;
  createHeader: (input: Record<string, unknown>) => Promise<unknown>;
  createNamedRange: (input: Record<string, unknown>) => Promise<unknown>;
  createParagraphBullets: (input: Record<string, unknown>) => Promise<unknown>;
  createTab: (input: Record<string, unknown>) => Promise<unknown>;
  deleteContentRange: (input: Record<string, unknown>) => Promise<unknown>;
  deleteFooter: (input: Record<string, unknown>) => Promise<unknown>;
  deleteHeader: (input: Record<string, unknown>) => Promise<unknown>;
  deleteNamedRange: (input: Record<string, unknown>) => Promise<unknown>;
  deleteParagraphBullets: (input: Record<string, unknown>) => Promise<unknown>;
  deleteTab: (input: Record<string, unknown>) => Promise<unknown>;
  deleteTableColumn: (input: Record<string, unknown>) => Promise<unknown>;
  deleteTableRow: (input: Record<string, unknown>) => Promise<unknown>;
  exportDocumentAsPdf: (input: Record<string, unknown>) => Promise<unknown>;
  getDriveFileMetadata: (input: Record<string, unknown>) => Promise<unknown>;
  getSpreadsheetValues: (input: Record<string, unknown>) => Promise<unknown>;
  getDocumentById: (input: Record<string, unknown>) => Promise<unknown>;
  getDocumentEndIndex: (input: Record<string, unknown>) => Promise<unknown>;
  getDocumentPlaintext: (input: Record<string, unknown>) => Promise<unknown>;
  insertImageInTableCell: (input: Record<string, unknown>) => Promise<unknown>;
  insertInlineImage: (input: Record<string, unknown>) => Promise<unknown>;
  insertPageBreak: (input: Record<string, unknown>) => Promise<unknown>;
  insertTable: (input: Record<string, unknown>) => Promise<unknown>;
  insertTableColumn: (input: Record<string, unknown>) => Promise<unknown>;
  insertTableRow: (input: Record<string, unknown>) => Promise<unknown>;
  insertText: (input: Record<string, unknown>) => Promise<unknown>;
  insertTextInTableCell: (input: Record<string, unknown>) => Promise<unknown>;
  listDriveItemPermissions: (input: Record<string, unknown>) => Promise<unknown>;
  listSpreadsheetCharts: (input: Record<string, unknown>) => Promise<unknown>;
  replaceAllText: (input: Record<string, unknown>) => Promise<unknown>;
  replaceImage: (input: Record<string, unknown>) => Promise<unknown>;
  searchDocuments: (input: Record<string, unknown>) => Promise<unknown>;
  unmergeTableCells: (input: Record<string, unknown>) => Promise<unknown>;
  updateDocumentMarkdown: (input: Record<string, unknown>) => Promise<unknown>;
  updateDocumentSectionMarkdown: (input: Record<string, unknown>) => Promise<unknown>;
  updateDocumentStyle: (input: Record<string, unknown>) => Promise<unknown>;
  updateExistingDocument: (input: Record<string, unknown>) => Promise<unknown>;
  updateTableRowStyle: (input: Record<string, unknown>) => Promise<unknown>;
  updateTabProperties: (input: Record<string, unknown>) => Promise<unknown>;
  uploadDriveFile: (input: Record<string, unknown>) => Promise<unknown>;
};

export const docsAccessSchema = z.custom<DocsAccess>();
