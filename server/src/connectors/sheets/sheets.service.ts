import { Inject, Injectable, Logger } from "@nestjs/common";
import { z } from "zod";

import type { SheetsAccess } from "../../agent-core/tools/sheets-access.ts";
import { AttachmentService } from "../../files/attachment.service.ts";
import { PrismaService } from "../../prisma.service.ts";
import { type ConnectionRow, ConnectionService } from "../connection.service.ts";
import {
  assertDailyFileQuota,
  downloadableFileSchema,
  saveDownloadedFile,
} from "../drive-file-limit.ts";
import { parseResponse } from "../workspace-helpers.ts";
import { aboutKey, createWorkspaceRunner, idsOf, type WorkspaceReplyInfo } from "../workspace-runner.ts";
import { type SheetsAccount, SheetsClient } from "./sheets-client.ts";

const exportFileSchema = z.object({ file: downloadableFileSchema }).loose();

/** What Dolphin may do in the Google Sheets of a user. Executes directly when requested. */
@Injectable()
export class SheetsService {
  private readonly logger = new Logger(SheetsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(SheetsClient) private readonly sheets: SheetsClient,
    @Inject(AttachmentService) private readonly attachments: AttachmentService,
  ) {}

  async connectionOf(userId: string): Promise<ConnectionRow | undefined> {
    const row = await this.connections.find(userId, "google_sheets");
    return row?.status === "active" ? row : undefined;
  }

  open(row: ConnectionRow, info: WorkspaceReplyInfo): SheetsAccess {
    const account: SheetsAccount = { userId: row.userId, accountId: row.vendorConnectionId };
    const { use, read, write, createOnce } = createWorkspaceRunner({
      connectorId: "google_sheets",
      serviceName: "Google Sheets",
      prisma: this.prisma,
      connections: this.connections,
      logger: this.logger,
      row,
      info,
    });

    const w = (action: string, tool: Parameters<SheetsClient["call"]>[1], input: Record<string, unknown>, ...keys: string[]) =>
      write(action, idsOf(input, ...keys), () => this.sheets.call(account, tool, input, true));
    const r = (tool: Parameters<SheetsClient["call"]>[1], input: Record<string, unknown>) =>
      read(() => this.sheets.call(account, tool, input, false));
    const c = (action: string, tool: Parameters<SheetsClient["call"]>[1], input: Record<string, unknown>, ...keys: string[]) =>
      createOnce(action, aboutKey(input, ...keys), () => this.sheets.call(account, tool, input, true));

    const exportFile = (tool: "GOOGLESHEETS_EXPORT_DRIVE_FILE" | "GOOGLESHEETS_EXPORT_SHEET_AS_PDF", input: Record<string, unknown>) =>
      use(async () => {
        await assertDailyFileQuota(this.attachments, row.userId);
        const raw = await this.sheets.call(account, tool, input);
        const parsed = parseResponse("Google Sheets", exportFileSchema, raw);
        const fileId =
          typeof input.file_id === "string"
            ? input.file_id
            : typeof input.spreadsheet_id === "string"
              ? input.spreadsheet_id
              : undefined;
        return saveDownloadedFile(this.attachments, row.userId, parsed.file, { signal: info.signal, fileId });
      });

    return {
      account: row.externalAccount,
      addSheet: (input) => c("add_sheet", "GOOGLESHEETS_ADD_SHEET", input, "spreadsheet_id", "title"),
      aggregateColumnData: (input) => r("GOOGLESHEETS_AGGREGATE_COLUMN_DATA", input),
      appendDimension: (input) => w("append_dimension", "GOOGLESHEETS_APPEND_DIMENSION", input, "spreadsheet_id"),
      autoResizeDimensions: (input) => w("auto_resize_dimensions", "GOOGLESHEETS_AUTO_RESIZE_DIMENSIONS", input, "spreadsheet_id"),
      batchClearValuesByDataFilter: (input) => w("batch_clear_values_by_data_filter", "GOOGLESHEETS_BATCH_CLEAR_VALUES_BY_DATA_FILTER", input, "spreadsheetId"),
      batchGet: (input) => r("GOOGLESHEETS_BATCH_GET", input),
      batchUpdateValuesByDataFilter: (input) => w("batch_update_values_by_data_filter", "GOOGLESHEETS_BATCH_UPDATE_VALUES_BY_DATA_FILTER", input, "spreadsheetId"),
      clearBasicFilter: (input) => w("clear_basic_filter", "GOOGLESHEETS_CLEAR_BASIC_FILTER", input, "spreadsheet_id"),
      clearValues: (input) => w("clear_values", "GOOGLESHEETS_CLEAR_VALUES", input, "spreadsheet_id"),
      createChart: (input) => c("create_chart", "GOOGLESHEETS_CREATE_CHART", input, "spreadsheet_id", "sheet_id", "title"),
      createSpreadsheet: (input) => c("create_spreadsheet", "GOOGLESHEETS_CREATE_GOOGLE_SHEET1", input, "title", "folder_id"),
      createColumn: (input) => w("create_column", "GOOGLESHEETS_CREATE_SPREADSHEET_COLUMN", input, "spreadsheet_id"),
      createRow: (input) => w("create_row", "GOOGLESHEETS_CREATE_SPREADSHEET_ROW", input, "spreadsheet_id"),
      deleteChart: (input) => w("delete_chart", "GOOGLESHEETS_DELETE_CHART", input, "spreadsheet_id"),
      deleteDimension: (input) => w("delete_dimension", "GOOGLESHEETS_DELETE_DIMENSION", input, "spreadsheet_id"),
      deleteSheet: (input) => w("delete_sheet", "GOOGLESHEETS_DELETE_SHEET", input, "spreadsheetId"),
      exportDriveFile: (input) => exportFile("GOOGLESHEETS_EXPORT_DRIVE_FILE", input),
      exportSheetAsPdf: (input) => exportFile("GOOGLESHEETS_EXPORT_SHEET_AS_PDF", input),
      findReplace: (input) => w("find_replace", "GOOGLESHEETS_FIND_REPLACE", input, "spreadsheetId"),
      formatCell: (input) => w("format_cell", "GOOGLESHEETS_FORMAT_CELL", input, "spreadsheet_id"),
      getConditionalFormatRules: (input) => r("GOOGLESHEETS_GET_CONDITIONAL_FORMAT_RULES", input),
      getDataValidationRules: (input) => r("GOOGLESHEETS_GET_DATA_VALIDATION_RULES", input),
      getDriveFileMetadata: (input) => r("GOOGLESHEETS_GET_DRIVE_FILE_METADATA", input),
      getSheetNames: (input) => r("GOOGLESHEETS_GET_SHEET_NAMES", input),
      getSpreadsheetByDataFilter: (input) => r("GOOGLESHEETS_GET_SPREADSHEET_BY_DATA_FILTER", input),
      getSpreadsheetInfo: (input) => r("GOOGLESHEETS_GET_SPREADSHEET_INFO", input),
      insertDimension: (input) => w("insert_dimension", "GOOGLESHEETS_INSERT_DIMENSION", input, "spreadsheet_id"),
      listCharts: (input) => r("GOOGLESHEETS_LIST_CHARTS", input),
      listDriveChanges: (input) => r("GOOGLESHEETS_LIST_DRIVE_CHANGES", input),
      lookupRow: (input) => r("GOOGLESHEETS_LOOKUP_SPREADSHEET_ROW", input),
      moveChart: (input) => w("move_chart", "GOOGLESHEETS_MOVE_CHART", input, "spreadsheet_id"),
      moveSpreadsheetToFolder: (input) => w("move_spreadsheet_to_folder", "GOOGLESHEETS_MOVE_SPREADSHEET_TO_FOLDER", input, "spreadsheet_id", "destination_folder_id"),
      mutateConditionalFormatRules: (input) => w("mutate_conditional_format_rules", "GOOGLESHEETS_MUTATE_CONDITIONAL_FORMAT_RULES", input, "spreadsheet_id"),
      searchDeveloperMetadata: (input) => r("GOOGLESHEETS_SEARCH_DEVELOPER_METADATA", input),
      searchSpreadsheets: (input) => r("GOOGLESHEETS_SEARCH_SPREADSHEETS", input),
      setBasicFilter: (input) => w("set_basic_filter", "GOOGLESHEETS_SET_BASIC_FILTER", input, "spreadsheetId"),
      setDataValidationRule: (input) => w("set_data_validation_rule", "GOOGLESHEETS_SET_DATA_VALIDATION_RULE", input, "spreadsheet_id"),
      sortRange: (input) => w("sort_range", "GOOGLESHEETS_SORT_RANGE", input, "spreadsheet_id"),
      copySheetTo: (input) => w("copy_sheet_to", "GOOGLESHEETS_SPREADSHEETS_SHEETS_COPY_TO", input, "spreadsheet_id", "destination_spreadsheet_id"),
      appendValues: (input) => w("append_values", "GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND", input, "spreadsheetId"),
      batchClearValues: (input) => w("batch_clear_values", "GOOGLESHEETS_SPREADSHEETS_VALUES_BATCH_CLEAR", input, "spreadsheet_id"),
      batchGetByDataFilter: (input) => r("GOOGLESHEETS_SPREADSHEETS_VALUES_BATCH_GET_BY_DATA_FILTER", input),
      updateChart: (input) => w("update_chart", "GOOGLESHEETS_UPDATE_CHART", input, "spreadsheet_id"),
      updateDimensionProperties: (input) => w("update_dimension_properties", "GOOGLESHEETS_UPDATE_DIMENSION_PROPERTIES", input, "spreadsheet_id"),
      updateSheetProperties: (input) => w("update_sheet_properties", "GOOGLESHEETS_UPDATE_SHEET_PROPERTIES", input, "spreadsheetId"),
      updateSpreadsheetProperties: (input) => w("update_spreadsheet_properties", "GOOGLESHEETS_UPDATE_SPREADSHEET_PROPERTIES", input, "spreadsheetId"),
      batchUpdateValues: (input) => w("batch_update_values", "GOOGLESHEETS_UPDATE_VALUES_BATCH", input, "spreadsheet_id"),
      upsertRows: (input) => w("upsert_rows", "GOOGLESHEETS_UPSERT_ROWS", input, "spreadsheetId"),
      getValues: (input) => r("GOOGLESHEETS_VALUES_GET", input),
      updateValues: (input) => w("update_values", "GOOGLESHEETS_VALUES_UPDATE", input, "spreadsheet_id"),
    };
  }
}
