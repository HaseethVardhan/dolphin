import { Inject, Injectable } from "@nestjs/common";

import { ComposioService } from "../composio.service.ts";

/**
 * Composio changes what its tools take and give, so we name the version that this file was written for. Before
 * you raise it, run `npm run check:sheets`, which compares every call below with what Composio says of it.
 */
export const GOOGLE_SHEETS_VERSION = "20261224_00";

/** All 50 active Google Sheets operations offered to Dolphin. */
export const GOOGLE_SHEETS_TOOLS = {
  GOOGLESHEETS_ADD_SHEET: ["title", "properties", "force_unique", "spreadsheet_id"],
  GOOGLESHEETS_AGGREGATE_COLUMN_DATA: ["operation", "sheet_name", "search_value", "search_column", "target_column", "case_sensitive", "has_header_row", "spreadsheet_id", "percentage_total", "additional_filters"],
  GOOGLESHEETS_APPEND_DIMENSION: ["length", "sheet_id", "dimension", "spreadsheet_id", "response_ranges", "response_include_grid_data", "include_spreadsheet_in_response"],
  GOOGLESHEETS_AUTO_RESIZE_DIMENSIONS: ["sheet_id", "dimension", "end_index", "sheet_name", "start_index", "spreadsheet_id"],
  GOOGLESHEETS_BATCH_CLEAR_VALUES_BY_DATA_FILTER: ["dataFilters", "spreadsheetId"],
  GOOGLESHEETS_BATCH_GET: ["ranges", "majorDimension", "spreadsheet_id", "valueRenderOption", "dateTimeRenderOption", "empty_strings_filtered"],
  GOOGLESHEETS_BATCH_UPDATE_VALUES_BY_DATA_FILTER: ["data", "spreadsheetId", "valueInputOption", "includeValuesInResponse", "responseValueRenderOption", "responseDateTimeRenderOption"],
  GOOGLESHEETS_CLEAR_BASIC_FILTER: ["sheet_id", "spreadsheet_id", "response_ranges", "response_include_grid_data", "include_spreadsheet_in_response"],
  GOOGLESHEETS_CLEAR_VALUES: ["range", "spreadsheet_id"],
  GOOGLESHEETS_CREATE_CHART: ["title", "sheet_id", "subtitle", "chart_spec", "chart_type", "data_range", "x_axis_title", "y_axis_title", "background_red", "spreadsheet_id", "background_blue", "legend_position", "background_green"],
  GOOGLESHEETS_CREATE_GOOGLE_SHEET1: ["title", "folder_id", "folder_name"],
  GOOGLESHEETS_CREATE_SPREADSHEET_COLUMN: ["sheet_id", "sheet_name", "insert_index", "spreadsheet_id", "response_ranges", "inherit_from_before", "response_include_grid_data", "include_spreadsheet_in_response"],
  GOOGLESHEETS_CREATE_SPREADSHEET_ROW: ["sheet_id", "sheet_name", "insert_index", "spreadsheet_id", "response_ranges", "inherit_from_before", "response_include_grid_data", "include_spreadsheet_in_response"],
  GOOGLESHEETS_DELETE_CHART: ["chart_id", "spreadsheet_id"],
  GOOGLESHEETS_DELETE_DIMENSION: ["sheet_id", "dimension", "end_index", "sheet_name", "start_index", "spreadsheet_id", "response_ranges", "delete_dimension_request", "response_include_grid_data", "include_spreadsheet_in_response"],
  GOOGLESHEETS_DELETE_SHEET: ["sheetId", "spreadsheetId", "responseRanges", "responseIncludeGridData", "includeSpreadsheetInResponse"],
  GOOGLESHEETS_EXPORT_DRIVE_FILE: ["file_id", "mime_type"],
  GOOGLESHEETS_EXPORT_SHEET_AS_PDF: ["portrait", "sheet_id", "top_margin", "left_margin", "fit_to_width", "print_titles", "right_margin", "bottom_margin", "end_row_index", "show_gridlines", "spreadsheet_id", "show_sheet_name", "start_row_index", "end_column_index", "repeat_frozen_rows", "start_column_index"],
  GOOGLESHEETS_FIND_REPLACE: ["find", "range", "replace", "sheetId", "allSheets", "matchCase", "sheetName", "endRowIndex", "rangeSheetId", "searchByRegex", "spreadsheetId", "startRowIndex", "endColumnIndex", "includeFormulas", "matchEntireCell", "startColumnIndex"],
  GOOGLESHEETS_FORMAT_CELL: ["red", "blue", "bold", "green", "range", "italic", "fontSize", "text_link", "underline", "sheet_name", "text_color", "font_family", "padding_top", "border_color", "border_style", "padding_left", "worksheet_id", "end_row_index", "padding_right", "strikethrough", "wrap_strategy", "padding_bottom", "spreadsheet_id", "text_direction", "start_row_index", "background_alpha", "background_color", "end_column_index", "number_format_type", "start_column_index", "vertical_alignment", "text_rotation_angle", "horizontal_alignment", "number_format_pattern", "hyperlink_display_type", "text_rotation_vertical"],
  GOOGLESHEETS_GET_CONDITIONAL_FORMAT_RULES: ["sheet_id", "sheet_title", "spreadsheet_id", "exclude_tables_in_banded_ranges"],
  GOOGLESHEETS_GET_DATA_VALIDATION_RULES: ["ranges", "sheetId", "sheetTitle", "includeEmpty", "spreadsheetId"],
  GOOGLESHEETS_GET_DRIVE_FILE_METADATA: ["fields", "fileId", "includeLabels", "supportsAllDrives", "includePermissionsForView"],
  GOOGLESHEETS_GET_SHEET_NAMES: ["exclude_hidden", "spreadsheet_id"],
  GOOGLESHEETS_GET_SPREADSHEET_BY_DATA_FILTER: ["dataFilters", "spreadsheetId", "includeGridData", "excludeTablesInBandedRanges"],
  GOOGLESHEETS_GET_SPREADSHEET_INFO: ["fields", "ranges", "spreadsheet_id", "include_grid_data", "exclude_tables_in_banded_ranges"],
  GOOGLESHEETS_INSERT_DIMENSION: ["spreadsheet_id", "response_ranges", "insert_dimension", "response_include_grid_data", "include_spreadsheet_in_response"],
  GOOGLESHEETS_LIST_CHARTS: ["chart_id", "sheet_id", "include_spec", "spreadsheet_id"],
  GOOGLESHEETS_LIST_DRIVE_CHANGES: ["spaces", "drive_id", "page_size", "page_token", "include_labels", "include_removed", "supports_all_drives", "restrict_to_my_drive", "include_corpus_removals", "include_permissions_for_view", "include_items_from_all_drives"],
  GOOGLESHEETS_LOOKUP_SPREADSHEET_ROW: ["query", "range", "case_sensitive", "spreadsheet_id", "value_render_option", "normalize_whitespace", "date_time_render_option"],
  GOOGLESHEETS_MOVE_CHART: ["chart_id", "new_sheet", "width_pixels", "height_pixels", "spreadsheet_id", "anchor_sheet_id", "offset_x_pixels", "offset_y_pixels", "target_sheet_id", "anchor_row_index", "anchor_column_index"],
  GOOGLESHEETS_MOVE_SPREADSHEET_TO_FOLDER: ["spreadsheet_id", "destination_folder_id"],
  GOOGLESHEETS_MUTATE_CONDITIONAL_FORMAT_RULES: ["rule", "index", "sheet_id", "new_index", "operation", "spreadsheet_id"],
  GOOGLESHEETS_SEARCH_DEVELOPER_METADATA: ["dataFilters", "spreadsheetId"],
  GOOGLESHEETS_SEARCH_SPREADSHEETS: ["query", "order_by", "page_token", "max_results", "search_type", "starred_only", "created_after", "modified_after", "shared_with_me", "include_trashed", "include_shared_drives"],
  GOOGLESHEETS_SET_BASIC_FILTER: ["filter", "spreadsheetId", "responseRanges", "responseIncludeGridData", "includeSpreadsheetInResponse"],
  GOOGLESHEETS_SET_DATA_VALIDATION_RULE: ["mode", "strict", "values", "formula", "sheet_id", "end_row_index", "input_message", "show_custom_ui", "spreadsheet_id", "source_range_a1", "start_row_index", "validation_type", "condition_values", "end_column_index", "start_column_index", "filtered_rows_included"],
  GOOGLESHEETS_SORT_RANGE: ["range", "sortSpecs", "responseRanges", "spreadsheet_id", "responseIncludeGridData", "includeSpreadsheetInResponse"],
  GOOGLESHEETS_SPREADSHEETS_SHEETS_COPY_TO: ["sheet_id", "spreadsheet_id", "destination_spreadsheet_id"],
  GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND: ["range", "values", "spreadsheetId", "majorDimension", "insertDataOption", "valueInputOption", "includeValuesInResponse", "responseValueRenderOption", "responseDateTimeRenderOption"],
  GOOGLESHEETS_SPREADSHEETS_VALUES_BATCH_CLEAR: ["ranges", "spreadsheet_id"],
  GOOGLESHEETS_SPREADSHEETS_VALUES_BATCH_GET_BY_DATA_FILTER: ["dataFilters", "spreadsheetId", "majorDimension", "valueRenderOption", "dateTimeRenderOption"],
  GOOGLESHEETS_UPDATE_CHART: ["chart_id", "chart_spec", "spreadsheet_id"],
  GOOGLESHEETS_UPDATE_DIMENSION_PROPERTIES: ["sheet_id", "dimension", "end_index", "pixel_size", "sheet_name", "start_index", "hidden_by_user", "spreadsheet_id", "response_ranges", "response_include_grid_data", "include_spreadsheet_in_response"],
  GOOGLESHEETS_UPDATE_SHEET_PROPERTIES: ["spreadsheetId", "responseRanges", "updateSheetProperties", "responseIncludeGridData", "includeSpreadsheetInResponse"],
  GOOGLESHEETS_UPDATE_SPREADSHEET_PROPERTIES: ["fields", "properties", "spreadsheetId", "responseRanges", "responseIncludeGridData", "includeSpreadsheetInResponse"],
  GOOGLESHEETS_UPDATE_VALUES_BATCH: ["data", "spreadsheet_id", "valueInputOption", "includeValuesInResponse", "responseValueRenderOption", "responseDateTimeRenderOption"],
  GOOGLESHEETS_UPSERT_ROWS: ["rows", "headers", "keyColumn", "sheetName", "strictMode", "tableStart", "spreadsheetId", "key_column_index"],
  GOOGLESHEETS_VALUES_GET: ["range", "end_row", "start_row", "spreadsheet_id", "major_dimension", "next_page_token", "max_response_bytes", "value_render_option", "date_time_render_option"],
  GOOGLESHEETS_VALUES_UPDATE: ["range", "values", "spreadsheet_id", "major_dimension", "auto_expand_sheet", "value_input_option", "include_values_in_response", "response_value_render_option", "response_datetime_render_option"],
} as const satisfies Record<string, readonly string[]>;

export type SheetsTool = keyof typeof GOOGLE_SHEETS_TOOLS;

/** Whose Google Sheets it is, with the id that Composio gave the account. */
export interface SheetsAccount {
  userId: string;
  accountId: string;
}

/** Google Sheets as Composio offers it. Access tracking, file limits, and audit logging live in `SheetsService`. */
@Injectable()
export class SheetsClient {
  constructor(@Inject(ComposioService) private readonly composio: ComposioService) {}

  /** Verifies that the connected Sheets token can reach Google Sheets. Composio has no profile endpoint for Sheets. */
  async verify(account: SheetsAccount): Promise<void> {
    await this.call(account, "GOOGLESHEETS_SEARCH_SPREADSHEETS", { max_results: 1 }, false);
  }

  call<T extends SheetsTool>(
    account: SheetsAccount,
    tool: T,
    input: Record<string, unknown>,
    isWrite = false,
  ): Promise<unknown> {
    const allowed = new Set<string>(GOOGLE_SHEETS_TOOLS[tool]);
    const cleaned = Object.fromEntries(
      Object.entries(input).filter(([key, value]) => value !== undefined && allowed.has(key)),
    );
    return this.composio.run({ ...account, tool, version: GOOGLE_SHEETS_VERSION, input: cleaned, isWrite });
  }
}
