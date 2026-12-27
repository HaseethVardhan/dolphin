import { z } from "zod";

/** The Google Sheets of the user, for one reply. What the tools give the model is what these return. */
export type SheetsAccess = {
  /** The account label shown to the model. */
  account: string;
  addSheet: (input: Record<string, unknown>) => Promise<unknown>;
  aggregateColumnData: (input: Record<string, unknown>) => Promise<unknown>;
  appendDimension: (input: Record<string, unknown>) => Promise<unknown>;
  autoResizeDimensions: (input: Record<string, unknown>) => Promise<unknown>;
  batchClearValuesByDataFilter: (input: Record<string, unknown>) => Promise<unknown>;
  batchGet: (input: Record<string, unknown>) => Promise<unknown>;
  batchUpdateValuesByDataFilter: (input: Record<string, unknown>) => Promise<unknown>;
  clearBasicFilter: (input: Record<string, unknown>) => Promise<unknown>;
  clearValues: (input: Record<string, unknown>) => Promise<unknown>;
  createChart: (input: Record<string, unknown>) => Promise<unknown>;
  createSpreadsheet: (input: Record<string, unknown>) => Promise<unknown>;
  createColumn: (input: Record<string, unknown>) => Promise<unknown>;
  createRow: (input: Record<string, unknown>) => Promise<unknown>;
  deleteChart: (input: Record<string, unknown>) => Promise<unknown>;
  deleteDimension: (input: Record<string, unknown>) => Promise<unknown>;
  deleteSheet: (input: Record<string, unknown>) => Promise<unknown>;
  exportDriveFile: (input: Record<string, unknown>) => Promise<unknown>;
  exportSheetAsPdf: (input: Record<string, unknown>) => Promise<unknown>;
  findReplace: (input: Record<string, unknown>) => Promise<unknown>;
  formatCell: (input: Record<string, unknown>) => Promise<unknown>;
  getConditionalFormatRules: (input: Record<string, unknown>) => Promise<unknown>;
  getDataValidationRules: (input: Record<string, unknown>) => Promise<unknown>;
  getDriveFileMetadata: (input: Record<string, unknown>) => Promise<unknown>;
  getSheetNames: (input: Record<string, unknown>) => Promise<unknown>;
  getSpreadsheetByDataFilter: (input: Record<string, unknown>) => Promise<unknown>;
  getSpreadsheetInfo: (input: Record<string, unknown>) => Promise<unknown>;
  insertDimension: (input: Record<string, unknown>) => Promise<unknown>;
  listCharts: (input: Record<string, unknown>) => Promise<unknown>;
  listDriveChanges: (input: Record<string, unknown>) => Promise<unknown>;
  lookupRow: (input: Record<string, unknown>) => Promise<unknown>;
  moveChart: (input: Record<string, unknown>) => Promise<unknown>;
  moveSpreadsheetToFolder: (input: Record<string, unknown>) => Promise<unknown>;
  mutateConditionalFormatRules: (input: Record<string, unknown>) => Promise<unknown>;
  searchDeveloperMetadata: (input: Record<string, unknown>) => Promise<unknown>;
  searchSpreadsheets: (input: Record<string, unknown>) => Promise<unknown>;
  setBasicFilter: (input: Record<string, unknown>) => Promise<unknown>;
  setDataValidationRule: (input: Record<string, unknown>) => Promise<unknown>;
  sortRange: (input: Record<string, unknown>) => Promise<unknown>;
  copySheetTo: (input: Record<string, unknown>) => Promise<unknown>;
  appendValues: (input: Record<string, unknown>) => Promise<unknown>;
  batchClearValues: (input: Record<string, unknown>) => Promise<unknown>;
  batchGetByDataFilter: (input: Record<string, unknown>) => Promise<unknown>;
  updateChart: (input: Record<string, unknown>) => Promise<unknown>;
  updateDimensionProperties: (input: Record<string, unknown>) => Promise<unknown>;
  updateSheetProperties: (input: Record<string, unknown>) => Promise<unknown>;
  updateSpreadsheetProperties: (input: Record<string, unknown>) => Promise<unknown>;
  batchUpdateValues: (input: Record<string, unknown>) => Promise<unknown>;
  upsertRows: (input: Record<string, unknown>) => Promise<unknown>;
  getValues: (input: Record<string, unknown>) => Promise<unknown>;
  updateValues: (input: Record<string, unknown>) => Promise<unknown>;
};

export const sheetsAccessSchema = z.custom<SheetsAccess>();
