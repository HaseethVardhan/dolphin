import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { sheetsAccessSchema } from "./sheets-access.ts";

const LONGEST_SUBJECT = 60;

export function sheetsSubjectOf(key: string) {
  return (input: Record<string, unknown>): string | null => {
    const value = input[key];
    if (typeof value !== "string") return null;
    const trimmed = value.trim().replace(/\s+/g, " ");
    return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
  };
}

const addSheet = tool({
  description: "Add a GRID sheet with rows and columns to an existing spreadsheet. This action does not create chart-only or DATA_SOURCE sheets. Use properties to configure the GRID sheet's dimensions, tab color, position, visibility, a",
  inputSchema: z.object({
    title: z.string().describe("The name for the new sheet tab. Must be unique within the spreadsheet. Example: \"Q3 Report\", \"Sales Data 2025\". This is a convenience parameter - alternatively, you can set this via properties.title.").optional(),
    properties: z.record(z.string(), z.unknown()).describe("Advanced GRID sheet properties such as dimensions, tab color, position, visibility, and text direction. For simple cases, use the title parameter directly.").optional(),
    force_unique: z.boolean().describe("When True (default), automatically ensures the sheet name is unique by appending a numeric suffix (e.g., '_2', '_3') if the requested name already exists. This makes the action resilient to retries an").optional(),
    spreadsheet_id: z.string().describe("REQUIRED. Cannot be empty. The ID of the target spreadsheet where the new sheet will be added. This is the long alphanumeric string in the Google Sheet URL (e.g., '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74O"),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.addSheet(input),
});

const aggregateColumnData = tool({
  description: "Aggregates data from a column in a Google Sheet, either across all rows or rows matching column-value filters. Supports sum, average, count, minimum, maximum, and percentage.",
  inputSchema: z.object({
    operation: z.enum(["sum", "average", "count", "min", "max", "percentage"]).describe("The mathematical operation to perform on the target column values."),
    sheet_name: z.string().describe("The name of the specific sheet within the spreadsheet. Matching is case-insensitive. If no exact match is found, partial matches will be attempted (e.g., 'overview' will match 'Overview 2025')."),
    search_value: z.string().describe("The exact value to search for in the search column. Case-sensitive by default. If not provided (or if search_column is not provided), all rows in the target column will be aggregated without filtering").optional(),
    search_column: z.string().describe("The column to search in for filtering rows. Can be a letter (e.g., 'A', 'B') or column name from header row (e.g., 'Region', 'Department'). If not provided, all rows in the target column will be aggre").optional(),
    target_column: z.string().describe("The column to aggregate data from. Can be a letter (e.g., 'C', 'D') or column name from header row (e.g., 'Sales', 'Revenue')."),
    case_sensitive: z.boolean().describe("Whether the search should be case-sensitive.").optional(),
    has_header_row: z.boolean().describe("Whether the first row contains column headers. If True, column names can be used for search_column and target_column.").optional(),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Sheets spreadsheet."),
    percentage_total: z.number().describe("For percentage operation, the total value to calculate percentage against. If not provided, uses sum of all values in target column.").optional(),
    additional_filters: z.array(z.unknown()).describe("Extra column=value conditions applied with AND logic on top of search_column/search_value. Use this to filter on multiple columns simultaneously. Example: [{\"column\": \"Region\", \"value\": \"APAC\"}] combi").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.aggregateColumnData(input),
});

const appendDimension = tool({
  description: "Tool to append new rows or columns to a sheet, increasing its size. Use when you need to add empty rows or columns to an existing sheet.",
  inputSchema: z.object({
    length: z.number().int().describe("The number of rows or columns to append."),
    sheet_id: z.number().int().describe("The numeric ID of the sheet (not the sheet name). This is a non-negative integer found in the sheet's URL as the 'gid' parameter (e.g., gid=0) or in the sheet properties. The first sheet in a spreadsh"),
    dimension: z.enum(["ROWS", "COLUMNS"]).describe("Specifies whether to append rows or columns."),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet."),
    response_ranges: z.array(z.string()).describe("Limits the ranges of the spreadsheet to include in the response.").optional(),
    response_include_grid_data: z.boolean().describe("True if grid data should be included in the response (if includeSpreadsheetInResponse is true).").optional(),
    include_spreadsheet_in_response: z.boolean().describe("True if the updated spreadsheet should be included in the response.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.appendDimension(input),
});

const autoResizeDimensions = tool({
  description: "Auto-fit column widths or row heights for a dimension range using batchUpdate.autoResizeDimensions. Use when you need to automatically adjust row heights or column widths to fit content after writing data.",
  inputSchema: z.object({
    sheet_id: z.number().int().describe("The numeric ID of the sheet to resize. Either sheet_id or sheet_name must be provided. If both are provided, sheet_name takes precedence and will be resolved to sheet_id.").optional(),
    dimension: z.enum(["ROWS", "COLUMNS"]).describe("The dimension to auto-resize. Use 'ROWS' to auto-fit row heights or 'COLUMNS' to auto-fit column widths."),
    end_index: z.number().int().describe("The zero-based end index of the dimension range to resize (exclusive). Must be greater than start_index. For example, to resize columns A-C, use start_index=0 and end_index=3."),
    sheet_name: z.string().describe("The name of the sheet to resize. Either sheet_id or sheet_name must be provided. Using sheet_name is recommended as it's more intuitive. If both sheet_id and sheet_name are provided, sheet_name takes").optional(),
    start_index: z.number().int().describe("The zero-based start index of the dimension range to resize (inclusive). For columns, 0 = column A. For rows, 0 = row 1."),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet containing the sheet to resize."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.autoResizeDimensions(input),
});

const batchClearValuesByDataFilter = tool({
  description: "Clears one or more ranges of values from a spreadsheet using data filters. The caller must specify the spreadsheet ID and one or more DataFilters. Ranges matching any of the specified data filters will be cleared. Only v",
  inputSchema: z.object({
    dataFilters: z.array(z.unknown()).describe("The DataFilters used to determine which ranges to clear."),
    spreadsheetId: z.string().describe("The ID of the spreadsheet to update."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.batchClearValuesByDataFilter(input),
});

const batchGet = tool({
  description: "Retrieves values from specified cell ranges in a Google Spreadsheet. If ranges are omitted or empty after filtering blank entries, it retrieves data from the first sheet.",
  inputSchema: z.object({
    ranges: z.array(z.string()).describe("A list of cell ranges in A1 notation from which to retrieve data. If this list is omitted, empty, or contains only empty strings, all data from the first sheet of the spreadsheet will be fetched. Empt").optional(),
    majorDimension: z.enum(["DIMENSION_UNSPECIFIED", "ROWS", "COLUMNS"]).describe("The major dimension for organizing data in results.").optional(),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Spreadsheet from which data will be retrieved. This is the ID found in the spreadsheet URL after /d/. You can provide either the spreadsheet ID directly or a full G"),
    valueRenderOption: z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).describe("How values should be rendered in the output. FORMATTED_VALUE: Values are calculated and formatted (default). UNFORMATTED_VALUE: Values are calculated but not formatted. FORMULA: Values are not calcula").optional(),
    dateTimeRenderOption: z.enum(["SERIAL_NUMBER", "FORMATTED_STRING"]).describe("How dates and times should be rendered in the output. SERIAL_NUMBER: Dates are returned as serial numbers (default). FORMATTED_STRING: Dates returned as formatted strings.").optional(),
    empty_strings_filtered: z.boolean().describe("Indicates whether empty strings were filtered from the response.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.batchGet(input),
});

const batchUpdateValuesByDataFilter = tool({
  description: "Tool to update values in ranges matching data filters. Use when you need to update specific data in a Google Sheet based on criteria rather than fixed cell ranges.",
  inputSchema: z.object({
    data: z.array(z.unknown()).describe("The new values to apply to the spreadsheet. If more than one range is matched by the specified DataFilter the specified values are applied to all of those ranges. Can be provided as a JSON string or a"),
    spreadsheetId: z.string().describe("The ID of the spreadsheet to update."),
    valueInputOption: z.enum(["INPUT_VALUE_OPTION_UNSPECIFIED", "RAW", "USER_ENTERED"]).describe("How the input data should be interpreted. RAW: Values are stored exactly as entered, without parsing. USER_ENTERED: Values are parsed as if typed by a user (numbers stay numbers, strings prefixed with"),
    includeValuesInResponse: z.boolean().describe("Determines if the update response should include the values of the cells that were updated. By default, responses do not include the updated values.").optional(),
    responseValueRenderOption: z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).describe("Determines how values in the response should be rendered. The default render option is FORMATTED_VALUE.").optional(),
    responseDateTimeRenderOption: z.enum(["SERIAL_NUMBER", "FORMATTED_STRING"]).describe("Determines how dates, times, and durations in the response should be rendered. This is ignored if responseValueRenderOption is FORMATTED_VALUE. The default dateTime render option is SERIAL_NUMBER.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.batchUpdateValuesByDataFilter(input),
});

const clearBasicFilter = tool({
  description: "Tool to clear the basic filter from a sheet. Use when you need to remove an existing basic filter from a specific sheet within a Google Spreadsheet.",
  inputSchema: z.object({
    sheet_id: z.number().int().describe("The ID of the sheet on which the basic filter should be cleared."),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet."),
    response_ranges: z.array(z.string()).describe("Limits the ranges included in the response spreadsheet. Only applicable when include_spreadsheet_in_response is true.").optional(),
    response_include_grid_data: z.boolean().describe("True if grid data should be returned in the response. Only applicable when include_spreadsheet_in_response is true.").optional(),
    include_spreadsheet_in_response: z.boolean().describe("Determines if the update response should include the spreadsheet resource.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.clearBasicFilter(input),
});

const clearValues = tool({
  description: "Clears cell content (preserving formatting and notes) from a specified A1 notation range in a Google Spreadsheet; the range must correspond to an existing sheet and cells.",
  inputSchema: z.object({
    range: z.string().describe("The A1 notation of the range to clear values from (e.g., 'Sheet1!A1:B2', 'MySheet!C:C', or 'A1:D5'). If the sheet name is omitted (e.g., 'A1:B2'), the operation applies to the first visible sheet."),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Spreadsheet from which to clear values. This ID can be found in the URL of the spreadsheet."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.clearValues(input),
});

const createChart = tool({
  description: "Create a chart in a Google Sheets spreadsheet using a specified data range and chart type, or an optional full chart specification. The chart type and data range are required even when supplying a chart specification.",
  inputSchema: z.object({
    title: z.string().describe("Optional title for the chart.").optional(),
    sheet_id: z.number().int().describe("The numeric sheetId (not the sheet name/title) of the worksheet where the chart will be created. This is a unique integer identifier for the sheet within the spreadsheet. The first/default sheet typic"),
    subtitle: z.string().describe("Optional subtitle for the chart.").optional(),
    chart_spec: z.record(z.string(), z.unknown()).describe("Optional full ChartSpec object to send to the Google Sheets API. Use this to support ALL chart types and advanced options. Must set exactly one of: basicChart, pieChart, bubbleChart, candlestickChart,").optional(),
    chart_type: z.string().describe("Type of chart to create. Supported types: BAR, LINE, AREA, COLUMN, SCATTER, COMBO, STEPPED_AREA, PIE, HISTOGRAM, BUBBLE, CANDLESTICK, TREEMAP, WATERFALL, ORG, SCORECARD. Case-insensitive and whitespac"),
    data_range: z.string().describe("A single contiguous range of data for the chart in A1 notation (e.g., 'A1:C10' or 'Sheet1!B2:D20'). Must be a single continuous range - comma-separated multi-ranges (e.g., 'A1:A10,C1:C10') are not sup"),
    x_axis_title: z.string().describe("Optional title for the X-axis.").optional(),
    y_axis_title: z.string().describe("Optional title for the Y-axis.").optional(),
    background_red: z.number().describe("Red component of chart background color (0.0-1.0). If not specified, uses default.").optional(),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Sheets spreadsheet where the chart will be created. Must be the actual spreadsheet ID from the URL (e.g., '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'), NOT the s"),
    background_blue: z.number().describe("Blue component of chart background color (0.0-1.0). If not specified, uses default.").optional(),
    legend_position: z.string().describe("Position of the chart legend. Options: BOTTOM_LEGEND, TOP_LEGEND, LEFT_LEGEND, RIGHT_LEGEND, NO_LEGEND.").optional(),
    background_green: z.number().describe("Green component of chart background color (0.0-1.0). If not specified, uses default.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.createChart(input),
});

const createSpreadsheet = tool({
  description: "Creates a new Google Spreadsheet in Drive with an optional title and folder ID or exact folder name. Multiple matching folders return choices before creation; if moving a created spreadsheet to the requested folder fails",
  inputSchema: z.object({
    title: z.string().describe("The title for the new Google Sheet. If omitted, Google will create a spreadsheet with a default name like 'Untitled spreadsheet'.").optional(),
    folder_id: z.string().describe("Google Drive folder ID where the spreadsheet should be created. If provided, the spreadsheet will be moved to this folder after creation. Takes precedence over folder_name.").optional(),
    folder_name: z.string().describe("Google Drive folder name where the spreadsheet should be created. If provided and folder_id is not provided, the action will search for a folder with this exact name. If multiple folders match, you'll").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.createSpreadsheet(input),
});

const createColumn = tool({
  description: "Inserts a new column in a Google Spreadsheet at a specified index. Select the target sheet by numeric ID or name; if neither is provided, sheet ID 0 is used.",
  inputSchema: z.object({
    sheet_id: z.number().int().describe("The numeric identifier of the specific sheet (tab) within the spreadsheet. Defaults to 0 (the first sheet) if neither sheet_id nor sheet_name is provided. Use GOOGLESHEETS_GET_SHEET_NAMES or GOOGLESHE").optional(),
    sheet_name: z.string().describe("The name (title) of the sheet/tab where the column will be added. If provided, the action will look up the sheet_id automatically. If both sheet_id and sheet_name are provided, sheet_id takes preceden").optional(),
    insert_index: z.number().int().describe("The 0-based index at which the new column will be inserted. For example, an index of 0 inserts the column before the current first column (A), and an index of 1 inserts it between the current columns").optional(),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Spreadsheet where the column will be created."),
    response_ranges: z.array(z.string()).describe("Limits the ranges of the spreadsheet to include in the response. Only used if includeSpreadsheetInResponse is true.").optional(),
    inherit_from_before: z.boolean().describe("If true, the new column inherits properties (e.g., formatting, width) from the column immediately to its left (the preceding column). If false (default), it inherits from the column immediately to its").optional(),
    response_include_grid_data: z.boolean().describe("If true, grid data will be included in the response (only used if includeSpreadsheetInResponse is true).").optional(),
    include_spreadsheet_in_response: z.boolean().describe("If true, the updated spreadsheet will be included in the response. Defaults to true if not specified.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.createColumn(input),
});

const createRow = tool({
  description: "Inserts a new, empty row into a specified sheet of a Google Spreadsheet at a given index, optionally inheriting formatting from the row above.",
  inputSchema: z.object({
    sheet_id: z.number().int().describe("The numeric identifier of the sheet (tab) within the spreadsheet where the row will be inserted. This ID (gid) is found in the URL of the spreadsheet (e.g., '0' for the first sheet). Either sheet_id o").optional(),
    sheet_name: z.string().describe("The human-readable name of the sheet (tab) within the spreadsheet where the row will be inserted (e.g., 'Sheet1'). Either sheet_id or sheet_name must be provided. If both are provided, sheet_id takes").optional(),
    insert_index: z.number().int().describe("The 0-based index at which the new row should be inserted. For example, an index of 0 inserts the row at the beginning of the sheet. If the index is greater than the current number of rows, the row is").optional(),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Spreadsheet. Can be provided as the ID (e.g., '1qpyC0XzHc_-_d824s2VfopkHh7D0jW4aXCS1D_AlGA') or as a full URL (the ID will be extracted automatically)."),
    response_ranges: z.array(z.string()).describe("Limits the ranges included in the response spreadsheet. Only meaningful when include_spreadsheet_in_response is True. Use A1 notation (e.g., ['Sheet1!A1:D10']).").optional(),
    inherit_from_before: z.boolean().describe("If True, the newly inserted row will inherit formatting and properties from the row immediately preceding its insertion point. If False, it will have default formatting.").optional(),
    response_include_grid_data: z.boolean().describe("If True, grid data will be included in the response spreadsheet. Only meaningful when include_spreadsheet_in_response is True. Default is False.").optional(),
    include_spreadsheet_in_response: z.boolean().describe("If True, the response will include the full updated Spreadsheet resource. Default behavior includes the spreadsheet when this parameter is not specified.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.createRow(input),
});

const deleteChart = tool({
  description: "Delete an existing chart from a Google Sheets spreadsheet. Use this action when you need to remove a chart that is no longer needed or needs to be replaced. This action is irreversible — once a chart is deleted, it canno",
  inputSchema: z.object({
    chart_id: z.number().int().describe("The unique numeric identifier of the chart to delete (also known as objectId or chartId). This is the chart's ID within the spreadsheet, not the sheet ID. You can retrieve chart IDs using the 'Get Spr"),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Sheets spreadsheet containing the chart to delete. Must be the actual spreadsheet ID from the URL (e.g., '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'), NOT the sp"),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.deleteChart(input),
});

const deleteDimension = tool({
  description: "Tool to delete specified rows or columns from a sheet in a Google Spreadsheet. Use when you need to remove a range of rows or columns.",
  inputSchema: z.object({
    sheet_id: z.number().int().describe("The unique numeric ID of the sheet (not the index/position). This ID is assigned by Google Sheets and does not change when sheets are reordered. Use GOOGLESHEETS_GET_SPREADSHEET_INFO to find the sheet").optional(),
    dimension: z.enum(["ROWS", "COLUMNS"]).describe("The dimension to delete (ROWS or COLUMNS).").optional(),
    end_index: z.number().int().describe("The zero-based end index of the range to delete, exclusive. Must be greater than start_index and at most equal to the sheet's current row/column count. Note: Cannot delete all rows or columns from a s").optional(),
    sheet_name: z.string().describe("The name/title of the sheet from which to delete the dimension. Using sheet_name is recommended as it's more intuitive than sheet_id. Either sheet_id or sheet_name must be provided.").optional(),
    start_index: z.number().int().describe("The zero-based start index of the range to delete, inclusive. Must be less than end_index and within the sheet's current row/column count. Note: Cannot delete all rows or columns from a sheet - at lea").optional(),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet."),
    response_ranges: z.array(z.string()).describe("Limits the ranges of cells included in the response spreadsheet.").optional(),
    delete_dimension_request: z.record(z.string(), z.unknown()).describe("The details for the delete dimension request object.").optional(),
    response_include_grid_data: z.boolean().describe("True if grid data should be returned. This parameter is ignored if a field mask was set in the request.").optional(),
    include_spreadsheet_in_response: z.boolean().describe("Determines if the update response should include the spreadsheet resource.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.deleteDimension(input),
});

const deleteSheet = tool({
  description: "Tool to delete a sheet (worksheet) from a spreadsheet. Use when you need to remove a specific sheet from a Google Sheet document.",
  inputSchema: z.object({
    sheetId: z.number().int().describe("The ID of the sheet to delete. Note: A spreadsheet must contain at least one sheet, so you cannot delete the last remaining sheet. If the sheet is of DATA_SOURCE type, the associated DataSource is als"),
    spreadsheetId: z.string().describe("The ID of the spreadsheet from which to delete the sheet."),
    responseRanges: z.array(z.string()).describe("Limits which ranges are returned when includeSpreadsheetInResponse is true. Only meaningful if includeSpreadsheetInResponse is set to true. Ranges should be in A1 notation (e.g., 'Sheet1!A1:B10').").optional(),
    responseIncludeGridData: z.boolean().describe("True if grid data should be returned in the response spreadsheet. Only meaningful when includeSpreadsheetInResponse is true and no field mask is set on the request.").optional(),
    includeSpreadsheetInResponse: z.boolean().describe("Determines if the spreadsheet resource should be returned in the response. If true, the response includes the updated spreadsheet resource with all its sheets, properties, and metadata.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.deleteSheet(input),
});

const exportDriveFile = tool({
  description: "Gives you all that is in a spreadsheet, in words: use the XLSX type for all sheets, or text/csv for the first one. For a part of it, read the cells. It does not give the user a file: for that, tell them to open the spreadsheet and choose File, Download.",
  inputSchema: z.object({
    file_id: z.string().describe("Opaque Drive file ID of a native Google Sheets spreadsheet, not its title or URL."),
    mime_type: z.enum(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.oasis.opendocument.spreadsheet", "application/pdf", "application/zip", "text/csv", "text/tab-separated-values"]).describe("Official Drive export MIME type for spreadsheets: XLSX, ODS, PDF, zipped HTML, CSV, or TSV. CSV and TSV export only the first sheet."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.exportDriveFile(input),
});

const exportSheetAsPdf = tool({
  description: "Gives you what one sheet or a range says when it is a PDF, page by page. Use it only when the pages matter. It does not give the user a file: for that, tell them to open the spreadsheet and choose File, Download, PDF.",
  inputSchema: z.object({
    portrait: z.boolean().describe("Whether to use portrait orientation, mapped to portrait.").optional(),
    sheet_id: z.number().int().describe("Numeric ID of the sheet tab to export (the gid in a Sheets URL), not the tab title or spreadsheet ID."),
    top_margin: z.number().describe("Top margin passed to the sample-backed top_margin control. Google does not formally document its unit or accepted range.").optional(),
    left_margin: z.number().describe("Left margin passed to the sample-backed left_margin control. Google does not formally document its unit or accepted range.").optional(),
    fit_to_width: z.boolean().describe("Value for the sample-backed fitw PDF print control.").optional(),
    print_titles: z.boolean().describe("Value for the sample-backed printtitle PDF print control.").optional(),
    right_margin: z.number().describe("Right margin passed to the sample-backed right_margin control. Google does not formally document its unit or accepted range.").optional(),
    bottom_margin: z.number().describe("Bottom margin passed to the sample-backed bottom_margin control. Google does not formally document its unit or accepted range.").optional(),
    end_row_index: z.number().int().describe("Sample-backed r2 range control. It must exceed start_row_index; Google does not formally document this browser-route key.").optional(),
    show_gridlines: z.boolean().describe("Whether to show sheet gridlines in the PDF.").optional(),
    spreadsheet_id: z.string().describe("Google Sheets spreadsheet ID or original docs.google.com Sheets URL, not the spreadsheet title. Published /d/e/ URLs are not supported."),
    show_sheet_name: z.boolean().describe("Whether to print the sheet name, mapped to sheetnames.").optional(),
    start_row_index: z.number().int().describe("Sample-backed r1 range control. Supply it with all other range indices; Google does not formally document this browser-route key.").optional(),
    end_column_index: z.number().int().describe("Sample-backed c2 range control. It must exceed start_column_index; Google does not formally document this browser-route key.").optional(),
    repeat_frozen_rows: z.boolean().describe("Value for the sample-backed fzr PDF print control.").optional(),
    start_column_index: z.number().int().describe("Sample-backed c1 range control. Supply it with all other range indices; Google does not formally document this browser-route key.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.exportSheetAsPdf(input),
});

const findReplace = tool({
  description: "Finds and replaces text across cells in a Google Spreadsheet, scoped to a sheet, range, or all sheets; if no scope is specified, it searches all sheets. Formula cells can be included explicitly when fixing formula refere",
  inputSchema: z.object({
    find: z.string().describe("The text to find. Can be a literal string or a regular expression pattern."),
    range: z.string().describe("A1 notation range string to search within (e.g., 'A1:B10', 'Sheet1!A1:B10'). When using A1 notation with a sheet name, you must also provide range_sheet_id to specify the numeric sheet ID (the API req").optional(),
    replace: z.string().describe("The text to replace the found instances with."),
    sheetId: z.number().int().describe("The numeric ID of the sheet to search the entire sheet (e.g., 0 for the first sheet). Mutually exclusive with sheet_name, range/range_sheet_id parameters, and all_sheets. You must specify exactly one").optional(),
    allSheets: z.boolean().describe("Whether to search across all sheets in the spreadsheet. Mutually exclusive with sheet_id and range parameters.").optional(),
    matchCase: z.boolean().describe("Whether the search should be case-sensitive.").optional(),
    sheetName: z.string().describe("The name/title of the sheet (tab) to search within (e.g., 'Sheet1', 'Sales Data'). The sheet name will be resolved to its numeric sheet ID. Mutually exclusive with sheet_id, range/range_sheet_id param").optional(),
    endRowIndex: z.number().int().describe("The end row (0-indexed, exclusive) of the range. Only used when range_sheet_id is provided without a 'range' parameter.").optional(),
    rangeSheetId: z.number().int().describe("The numeric sheet ID for a GridRange-based search. Required when using the 'range' parameter with A1 notation. Can also be used alone or with row/column index parameters to define a specific range. Mu").optional(),
    searchByRegex: z.boolean().describe("Whether to treat the find text as a regular expression.").optional(),
    spreadsheetId: z.string().describe("The ID of the spreadsheet to update."),
    startRowIndex: z.number().int().describe("The start row (0-indexed, inclusive) of the range. Only used when range_sheet_id is provided without a 'range' parameter.").optional(),
    endColumnIndex: z.number().int().describe("The end column (0-indexed, exclusive) of the range. Column A = 0, B = 1, etc. Only used when range_sheet_id is provided without a 'range' parameter.").optional(),
    includeFormulas: z.boolean().describe("Whether to include cells with formulas in the search. If true, formulas are searched and can be replaced. If false, only cell values (not formulas) are searched. If not specified, the default API beha").optional(),
    matchEntireCell: z.boolean().describe("Whether to match only cells that contain the entire search term.").optional(),
    startColumnIndex: z.number().int().describe("The start column (0-indexed, inclusive) of the range. Column A = 0, B = 1, etc. Only used when range_sheet_id is provided without a 'range' parameter.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.findReplace(input),
});

const formatCell = tool({
  description: "Formats specified properties of a cell range in a Google Sheets worksheet. Omitted formatting properties remain unchanged, except legacy RGB component and alpha inputs replace the full background color with omitted RGB c",
  inputSchema: z.object({
    red: z.number().describe("Red component of the background color (0.0-1.0). When any RGB component is supplied, omitted components default to 0.9.").optional(),
    blue: z.number().describe("Blue component of the background color (0.0-1.0). When any RGB component is supplied, omitted components default to 0.9.").optional(),
    bold: z.boolean().describe("Apply bold formatting.").optional(),
    green: z.number().describe("Green component of the background color (0.0-1.0). When any RGB component is supplied, omitted components default to 0.9.").optional(),
    range: z.string().describe("OPTION 1: Cell range in A1 notation (RECOMMENDED). Supports: single cells ('A1', 'F9'), cell ranges ('A1:B5'), open-ended ranges ('A2:A' downward, 'A2:2' rightward), entire columns ('A', 'I:J'), entir").optional(),
    italic: z.boolean().describe("Apply italic formatting.").optional(),
    fontSize: z.number().int().describe("Font size in points.").optional(),
    text_link: z.string().describe("Cell-level text link URI. Must include a URI scheme, such as 'https://' or 'mailto:'.").optional(),
    underline: z.boolean().describe("Apply underline formatting.").optional(),
    sheet_name: z.string().describe("The worksheet name/title (e.g., 'Sheet1', 'Q3 Report'). Provide either this field OR worksheet_id, not both. If both are provided, sheet_name takes precedence and will be resolved to worksheet_id.").optional(),
    text_color: z.string().describe("Text color as 6-digit hex.").optional(),
    font_family: z.string().describe("Font family.").optional(),
    padding_top: z.number().int().describe("Top padding in pixels.").optional(),
    border_color: z.string().describe("Border color as 6-digit hex.").optional(),
    border_style: z.enum(["DOTTED", "DASHED", "SOLID", "SOLID_MEDIUM", "SOLID_THICK", "NONE", "DOUBLE"]).describe("Border styles supported by Google Sheets.").optional(),
    padding_left: z.number().int().describe("Left padding in pixels.").optional(),
    worksheet_id: z.number().int().describe("The worksheet identifier. Accepts EITHER: (1) The sheetId from the Google Sheets API (a large number like 1534097477, obtainable via GOOGLESHEETS_GET_SPREADSHEET_INFO), OR (2) The 0-based positional i").optional(),
    end_row_index: z.number().int().describe("OPTION 2: 0-based index of the row AFTER the last row (exclusive). Required if 'range' is not provided. Must provide ALL four index fields together.").optional(),
    padding_right: z.number().int().describe("Right padding in pixels.").optional(),
    strikethrough: z.boolean().describe("Apply strikethrough formatting.").optional(),
    wrap_strategy: z.enum(["OVERFLOW_CELL", "LEGACY_WRAP", "CLIP", "WRAP"]).describe("How text wraps within cells.").optional(),
    padding_bottom: z.number().int().describe("Bottom padding in pixels.").optional(),
    spreadsheet_id: z.string().describe("Identifier of the Google Sheets spreadsheet."),
    text_direction: z.enum(["LEFT_TO_RIGHT", "RIGHT_TO_LEFT"]).describe("Text direction in a cell.").optional(),
    start_row_index: z.number().int().describe("OPTION 2: 0-based row index (row 1 = index 0, row 9 = index 8). Required if 'range' is not provided. Must provide ALL four index fields together.").optional(),
    background_alpha: z.number().describe("Background alpha from 0.0 to 1.0. Without background_color, RGB components omitted from the request default to 0.9.").optional(),
    background_color: z.string().describe("Background color as 6-digit hex.").optional(),
    end_column_index: z.number().int().describe("OPTION 2: 0-based index of the column AFTER the last column (exclusive). Required if 'range' is not provided. Must provide ALL four index fields together.").optional(),
    number_format_type: z.enum(["TEXT", "NUMBER", "PERCENT", "CURRENCY", "DATE", "TIME", "DATE_TIME", "SCIENTIFIC"]).describe("How number values should be represented to the user.").optional(),
    start_column_index: z.number().int().describe("OPTION 2: 0-based column index (A = 0, B = 1, F = 5). Required if 'range' is not provided. Must provide ALL four index fields together.").optional(),
    vertical_alignment: z.enum(["TOP", "MIDDLE", "BOTTOM"]).describe("Vertical alignment of text in a cell.").optional(),
    text_rotation_angle: z.number().int().describe("Text rotation angle from -90 to 90.").optional(),
    horizontal_alignment: z.enum(["LEFT", "CENTER", "RIGHT"]).describe("Horizontal alignment of text in a cell.").optional(),
    number_format_pattern: z.string().describe("Optional number/date pattern.").optional(),
    hyperlink_display_type: z.enum(["LINKED", "PLAIN_TEXT"]).describe("How a hyperlink should be displayed in a cell.").optional(),
    text_rotation_vertical: z.boolean().describe("Make text read top to bottom.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.formatCell(input),
});

const getConditionalFormatRules = tool({
  description: "List conditional formatting rules for each sheet (or a selected sheet) in a normalized, easy-to-edit form. Use when you need to view, audit, or prepare to modify conditional format rules.",
  inputSchema: z.object({
    sheet_id: z.number().int().describe("Optional filter: return rules only for the sheet with this exact numeric sheetId. If not provided, returns rules for all sheets. If both sheet_title and sheet_id are provided, sheet_id takes precedenc").optional(),
    sheet_title: z.string().describe("Optional filter: return rules only for the sheet with this exact title. If not provided, returns rules for all sheets.").optional(),
    spreadsheet_id: z.string().describe("Unique identifier of the Google Spreadsheet, typically found in its URL."),
    exclude_tables_in_banded_ranges: z.boolean().describe("True if tables should be excluded in the banded ranges. False if not set.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getConditionalFormatRules(input),
});

const getDataValidationRules = tool({
  description: "Tool to extract data validation rules from a Google Sheets spreadsheet. Use when you need to understand dropdown lists, allowed values, custom formulas, or other validation constraints for cells.",
  inputSchema: z.object({
    ranges: z.array(z.string()).describe("Optional list of A1 ranges to scan. If omitted, the entire sheet(s) will be scanned. WARNING: Scanning entire large sheets may be slow.").optional(),
    sheetId: z.number().int().describe("Optional sheet ID to filter by. If omitted, all sheets will be scanned.").optional(),
    sheetTitle: z.string().describe("Optional sheet title to filter by. If omitted, all sheets will be scanned.").optional(),
    includeEmpty: z.boolean().describe("If true, include cells without validation rules in the output. Default is false.").optional(),
    spreadsheetId: z.string().describe("The ID of the spreadsheet to request."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getDataValidationRules(input),
});

const getDriveFileMetadata = tool({
  description: "Get JSON metadata for one Drive file without downloading its content.",
  inputSchema: z.object({
    fields: z.string().describe("Google partial-response field mask for any valid Drive File fields, for example id,name,mimeType,modifiedTime or permissions(id,emailAddress,role). Omit for Drive's default metadata projection; use *").optional(),
    fileId: z.string().describe("Opaque Drive file ID to inspect, not a file name. A Google Sheets spreadsheet ID is also its Drive file ID."),
    includeLabels: z.string().describe("Comma-separated Drive label IDs to include in labelInfo. Include labelInfo in fields when using a custom projection.").optional(),
    supportsAllDrives: z.boolean().describe("Whether the caller supports both My Drive and shared-drive files. Defaults to true so a valid shared-drive file ID works.").optional(),
    includePermissionsForView: z.string().describe("Set to published to include permissions for the published view. Include permissions in fields when using a custom projection.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getDriveFileMetadata(input),
});

const getSheetNames = tool({
  description: "Lists all worksheet names from a specified Google Spreadsheet (which must exist), useful for discovering sheets before further operations.",
  inputSchema: z.object({
    exclude_hidden: z.boolean().describe("When True, hidden sheets will be excluded from the results. When False (default), all sheets including hidden ones are returned. Hidden sheets are sheets that have been hidden via the 'Hide sheet' opt").optional(),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Spreadsheet (alphanumeric string, typically 44 characters). Extract only the ID portion from URLs - do not include leading/trailing slashes, '/edit' suffixes, query"),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getSheetNames(input),
});

const getSpreadsheetByDataFilter = tool({
  description: "Returns the spreadsheet at the given ID, filtered by the specified data filters. Use this tool when you need to retrieve specific subsets of data from a Google Sheet based on criteria like A1 notation, developer metadata",
  inputSchema: z.object({
    dataFilters: z.array(z.unknown()).describe("The DataFilters used to select which ranges to retrieve. Supports A1 notation (e.g., 'Sheet1!A1:B2'), developer metadata lookup, or grid range filters. If empty or omitted, returns full spreadsheet me").optional(),
    spreadsheetId: z.string().describe("The ID of the spreadsheet to request."),
    includeGridData: z.boolean().describe("True if grid data should be returned. Ignored if a field mask is set.").optional(),
    excludeTablesInBandedRanges: z.boolean().describe("True if tables should be excluded in the banded ranges. False if not set.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getSpreadsheetByDataFilter(input),
});

const getSpreadsheetInfo = tool({
  description: "Retrieves metadata for a Google Spreadsheet using its ID. By default, returns essential information (ID, title, sheet properties) to avoid payload size issues. Use the fields parameter for comprehensive metadata or speci",
  inputSchema: z.object({
    fields: z.string().describe("Optional. Field mask specifying which fields to return. Uses Google's field mask syntax (comma-separated, dot-notation for nested fields). If not specified, a default mask returning common fields (spr").optional(),
    ranges: z.array(z.string()).describe("Optional. The ranges to retrieve from the spreadsheet, specified using A1 notation (e.g., 'Sheet1!A1:D5', 'Sheet2!A1:C4'). Multiple ranges can be requested simultaneously. If not specified, metadata f").optional(),
    spreadsheet_id: z.string().describe("Required. The Google Sheets spreadsheet ID or full URL. Accepts either the ID alone (e.g., '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms') or a full Google Sheets URL (e.g., 'https://docs.google.com/s").optional(),
    include_grid_data: z.boolean().describe("Optional. If true, grid data will be returned. This parameter is ignored if a field mask was set in the request. When false or not specified, only metadata is returned without cell values.").optional(),
    exclude_tables_in_banded_ranges: z.boolean().describe("Optional. If true, tables within banded ranges will be omitted from the response. Default is false when not specified.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getSpreadsheetInfo(input),
});

const insertDimension = tool({
  description: "Tool to insert new rows or columns into a sheet at a specified location. Use when you need to add empty rows or columns within an existing Google Sheet.",
  inputSchema: z.object({
    spreadsheet_id: z.string().describe("The ID of the spreadsheet to update."),
    response_ranges: z.array(z.string()).describe("Limits the ranges of the spreadsheet to include in the response.").optional(),
    insert_dimension: z.record(z.string(), z.unknown()).describe("The details for the insert dimension request."),
    response_include_grid_data: z.boolean().describe("True if grid data should be included in the response (if includeSpreadsheetInResponse is true).").optional(),
    include_spreadsheet_in_response: z.boolean().describe("True if the updated spreadsheet should be included in the response.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.insertDimension(input),
});

const listCharts = tool({
  description: "Lists all charts in a Google Sheets spreadsheet across all sheets, returning chart_id, sheet metadata, chart type, title, and position. Use this action when you need to discover what charts exist in a spreadsheet, retrie",
  inputSchema: z.object({
    chart_id: z.number().int().describe("Optional. Filter to a specific chart by its numeric chart ID. When provided, returns only the matching chart if it exists in the spreadsheet.").optional(),
    sheet_id: z.number().int().describe("Optional. Filter results to a single sheet's charts by providing the numeric sheet ID (not the sheet name). When omitted, returns charts from all sheets in the spreadsheet.").optional(),
    include_spec: z.boolean().describe("When true, include the full ChartSpec dictionary for each chart (contains all chart configuration details including series, axes, colors, etc.). When false (default), return only a compact summary wit").optional(),
    spreadsheet_id: z.string().describe("Required. The Google Sheets spreadsheet ID or full URL. Accepts either the ID alone (e.g., '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms') or a full Google Sheets URL (e.g., 'https://docs.google.com/s"),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.listCharts(input),
});

const listDriveChanges = tool({
  description: "Start a Drive change monitor or list one page after an existing token.",
  inputSchema: z.object({
    spaces: z.string().describe("Comma-separated Drive spaces to query. Each value must be drive or appDataFolder.").optional(),
    drive_id: z.string().describe("Shared-drive ID whose change feed to read. When supplied, supports_all_drives and include_items_from_all_drives are forced true.").optional(),
    page_size: z.number().int().describe("Maximum changes to return in this page (1-1000). Drive can return fewer changes than requested.").optional(),
    page_token: z.string().describe("Opaque token from Drive changes.getStartPageToken or the previous response's next_page_token. Omit it to start monitoring now; the action returns a fresh checkpoint without listing historical changes.").optional(),
    include_labels: z.string().describe("Comma-separated Drive label IDs whose data should be included in each changed file's labelInfo.").optional(),
    include_removed: z.boolean().describe("Include changes representing deletion or loss of access. Keep true for a complete incremental sync.").optional(),
    supports_all_drives: z.boolean().describe("Declare support for My Drive and shared drives. Automatically true when drive_id is supplied.").optional(),
    restrict_to_my_drive: z.boolean().describe("Restrict results to the My Drive hierarchy, excluding app data and shared files not added to My Drive.").optional(),
    include_corpus_removals: z.boolean().describe("Include the current file resource when it remains accessible even though it was removed from this change corpus. When true, include_removed is forced true.").optional(),
    include_permissions_for_view: z.string().describe("Set to published to include permissions for the published view; no other value is supported.").optional(),
    include_items_from_all_drives: z.boolean().describe("Include items from My Drive and shared drives. Automatically true when drive_id is supplied.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.listDriveChanges(input),
});

const lookupRow = tool({
  description: "Finds the first row in a specified A1 range or the first sheet where a cell matches the query after Unicode and invisible-character normalization. Matching is case-insensitive and trims surrounding whitespace by default;",
  inputSchema: z.object({
    query: z.string().describe("Exact text value to find; matches the entire content of a cell in a row."),
    range: z.string().describe("A1 notation range to search within. Supports cell ranges (e.g., 'Sheet1!A1:D5'), column-only ranges (e.g., 'Sheet1!A:Z'), and row-only ranges (e.g., 'Sheet1!1:1'). Defaults to the first sheet if omitt").optional(),
    case_sensitive: z.boolean().describe("If `True`, the query string search is case-sensitive.").optional(),
    spreadsheet_id: z.string().describe("Identifier of the Google Spreadsheet to search."),
    value_render_option: z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).describe("How cell values are rendered in the returned row data. unformatted: raw values without display formatting — dates appear as serial numbers, e.g. 46009.47 (default, keeps consistency with UPSERT). form").optional(),
    normalize_whitespace: z.boolean().describe("If `True`, strips leading and trailing whitespace from cell values before matching. This helps match cells like ' TOTAL ' or 'TOTAL ' when searching for 'TOTAL'.").optional(),
    date_time_render_option: z.string().describe("How dates and times are represented. FORMATTED_STRING: human-readable strings (e.g. '2025-12-18 11:17'). SERIAL_NUMBER: Excel-style serial numbers. Works with all value_render_option settings.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.lookupRow(input),
});

const moveChart = tool({
  description: "Move or resize an existing chart on a Google Sheets spreadsheet. Use this action when you need to reposition a chart to a different location on the same or different sheet, move it to a brand-new sheet, or change its siz",
  inputSchema: z.object({
    chart_id: z.number().int().describe("The unique numeric identifier of the chart to move within the spreadsheet. This is the chartId value (also known as objectId) returned when the chart was created or can be retrieved using GOOGLESHEETS"),
    new_sheet: z.boolean().describe("Set to true to move the chart to a brand-new sheet. Google Sheets will automatically create and name the new sheet. This is mutually exclusive with target_sheet_id and anchor_sheet_id.").optional(),
    width_pixels: z.number().int().describe("Width of the chart in pixels. Only valid when anchor_sheet_id is provided. If omitted, Google Sheets preserves the existing width.").optional(),
    height_pixels: z.number().int().describe("Height of the chart in pixels. Only valid when anchor_sheet_id is provided. If omitted, Google Sheets preserves the existing height.").optional(),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Sheets spreadsheet containing the chart to move. Must be the actual spreadsheet ID from the URL (e.g., '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'), NOT the spre"),
    anchor_sheet_id: z.number().int().describe("The numeric sheetId of the sheet to anchor the chart onto when repositioning via overlay coordinates. Required if any of anchor_row_index, anchor_column_index, offset_x_pixels, offset_y_pixels, width_").optional(),
    offset_x_pixels: z.number().int().describe("Horizontal pixel offset from the anchor cell. Only valid when anchor_sheet_id is provided. If omitted, Google Sheets preserves the existing horizontal offset.").optional(),
    offset_y_pixels: z.number().int().describe("Vertical pixel offset from the anchor cell. Only valid when anchor_sheet_id is provided. If omitted, Google Sheets preserves the existing vertical offset.").optional(),
    target_sheet_id: z.number().int().describe("The numeric sheetId of an existing sheet to move the chart to. The chart's anchor position on that sheet will remain unchanged. This is mutually exclusive with new_sheet and anchor_sheet_id. Use 'Get").optional(),
    anchor_row_index: z.number().int().describe("The 0-based row index of the anchor cell for overlay positioning. Required if anchor_sheet_id is set. Must be used together with anchor_column_index.").optional(),
    anchor_column_index: z.number().int().describe("The 0-based column index of the anchor cell for overlay positioning. Required if anchor_sheet_id is set. Must be used together with anchor_row_index.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.moveChart(input),
});

const moveSpreadsheetToFolder = tool({
  description: "Move an existing Google Spreadsheet to a different Google Drive folder.",
  inputSchema: z.object({
    spreadsheet_id: z.string().describe("ID of the existing Google Spreadsheet to move."),
    destination_folder_id: z.string().describe("ID of the Google Drive folder that should become the spreadsheet's parent."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.moveSpreadsheetToFolder(input),
});

const mutateConditionalFormatRules = tool({
  description: "Add, update, delete, or reorder conditional format rules on a Google Sheet. Use when you need to create, modify, or remove conditional formatting without manually building batchUpdate requests. Supports four operations: ",
  inputSchema: z.object({
    rule: z.record(z.string(), z.unknown()).describe("Conditional format rule specification.").optional(),
    index: z.number().int().describe("Zero-based index for the operation. Required for UPDATE, DELETE, MOVE. Optional for ADD (defaults to end of list).").optional(),
    sheet_id: z.number().int().describe("The unique numeric identifier of the sheet/tab to modify (NOT a zero-based index). This is a specific ID assigned by Google Sheets when the sheet is created, not the position of the sheet. You MUST fi"),
    new_index: z.number().int().describe("Destination index for MOVE operation. Required when operation is MOVE.").optional(),
    operation: z.enum(["ADD", "UPDATE", "DELETE", "MOVE"]).describe("Operation type: ADD (add new rule), UPDATE (replace rule), DELETE (remove rule), MOVE (change rule order/index)."),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet containing the sheet to modify. Found in the Google Sheets URL between '/d/' and '/edit'."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.mutateConditionalFormatRules(input),
});

const searchDeveloperMetadata = tool({
  description: "Tool to search for developer metadata in a spreadsheet. Use when you need to find specific metadata entries based on filters.",
  inputSchema: z.object({
    dataFilters: z.array(z.unknown()).describe("The data filters describing the criteria used to determine which DeveloperMetadata entries to return."),
    spreadsheetId: z.string().describe("The ID of the spreadsheet to retrieve metadata from."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.searchDeveloperMetadata(input),
});

const searchSpreadsheets = tool({
  description: "Search for Google spreadsheets accessible in Drive by name, content, dates, and other filters, including starred and shared-with-me status. Results are paginated, with up to 1,000 items per page; shared drives are includ",
  inputSchema: z.object({
    query: z.string().describe("Search query to filter spreadsheets. Behavior depends on the 'search_type' parameter. For advanced searches, use Google Drive query syntax with fields like 'name contains', 'fullText contains', or boo").optional(),
    order_by: z.string().describe("Sort order (comma-separated list for multi-field sorting). Valid fields: createdTime, folder, modifiedByMeTime, modifiedTime, name, name_natural, quotaBytesUsed, recency, sharedWithMeTime, starred, vi").optional(),
    page_token: z.string().describe("Token for retrieving the next page of results. Use the 'next_page_token' value from a previous response to get subsequent pages. Leave empty to get the first page.").optional(),
    max_results: z.number().int().describe("Maximum number of spreadsheets to return (1-1000). Defaults to 10.").optional(),
    search_type: z.enum(["name", "content", "both"]).describe("How to search: 'name' searches filenames only (prefix matching from the START of filenames), 'content' uses fullText search which searches file content, name, description, and metadata (Google Drive A").optional(),
    starred_only: z.boolean().describe("Whether to return only starred spreadsheets. Defaults to False.").optional(),
    created_after: z.string().describe("Return spreadsheets created after this date. Use RFC 3339 format like '2024-01-01T00:00:00Z'.").optional(),
    modified_after: z.string().describe("Return spreadsheets modified after this date. Use RFC 3339 format like '2024-01-01T00:00:00Z'.").optional(),
    shared_with_me: z.boolean().describe("Whether to return only spreadsheets shared with the current user. Defaults to False.").optional(),
    include_trashed: z.boolean().describe("Whether to include spreadsheets in trash. Defaults to False.").optional(),
    include_shared_drives: z.boolean().describe("Whether to include spreadsheets from shared drives you have access to. Defaults to True.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.searchSpreadsheets(input),
});

const setBasicFilter = tool({
  description: "Tool to set a basic filter on a sheet in a Google Spreadsheet. Use when you need to filter or sort data within a specific range on a sheet.",
  inputSchema: z.object({
    filter: z.record(z.string(), z.unknown()).describe("The filter to set."),
    spreadsheetId: z.string().describe("The ID of the spreadsheet."),
    responseRanges: z.array(z.string()).describe("Limits the ranges included in the response spreadsheet. Meaningful only if includeSpreadsheetInResponse is true.").optional(),
    responseIncludeGridData: z.boolean().describe("True if grid data should be returned. Meaningful only if includeSpreadsheetInResponse is true. Ignored if a field mask was set in the request.").optional(),
    includeSpreadsheetInResponse: z.boolean().describe("Determines if the updated spreadsheet resource appears in the response. Default is false.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.setBasicFilter(input),
});

const setDataValidationRule = tool({
  description: "Tool to set or clear data validation rules (including dropdowns) on a range in Google Sheets. Use when you need to apply dropdown lists, range-based dropdowns, or custom formula validation to cells.",
  inputSchema: z.object({
    mode: z.enum(["SET", "CLEAR"]).describe("Operation mode: 'SET' applies a validation rule to the range, 'CLEAR' removes any existing validation from the range."),
    strict: z.boolean().describe("Whether to reject invalid data (true) or show a warning (false). Default is true.").optional(),
    values: z.array(z.string()).describe("List of allowed values for dropdown. Required when validation_type='ONE_OF_LIST'. Each item becomes a dropdown option.").optional(),
    formula: z.string().describe("Custom formula for validation. Required when validation_type='CUSTOM_FORMULA'. Formula should evaluate to TRUE/FALSE. Example: '=A1>10'.").optional(),
    sheet_id: z.number().int().describe("The unique sheet ID (numeric identifier) where the validation rule will be applied. The first sheet created in a spreadsheet typically has ID 0, while additional sheets get unique IDs (e.g., 153409747"),
    end_row_index: z.number().int().describe("Ending row index (0-based, exclusive) for the validation range. To apply to row 1 only, use start_row_index=0 and end_row_index=1."),
    input_message: z.string().describe("Optional message shown to the user when they select the cell. Helpful hint about what values are expected.").optional(),
    show_custom_ui: z.boolean().describe("Whether to show a dropdown UI for list-based validation. Default is true. Set to true for dropdown lists.").optional(),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Sheets spreadsheet. Can be found in the spreadsheet URL between '/d/' and '/edit'."),
    source_range_a1: z.string().describe("Source range in A1 notation for dropdown values. Required when validation_type='ONE_OF_RANGE'. Example: 'Sheet1!A1:A10' or 'A1:A10'.").optional(),
    start_row_index: z.number().int().describe("Starting row index (0-based, inclusive) for the validation range. Row 1 is index 0."),
    validation_type: z.enum(["ONE_OF_LIST", "ONE_OF_RANGE", "CUSTOM_FORMULA", "NUMBER_GREATER", "NUMBER_GREATER_THAN_EQ", "NUMBER_LESS", "NUMBER_LESS_THAN_EQ", "NUMBER_EQ", "NUMBER_NOT_EQ", "NUMBER_BETWEEN", "NUMBER_NOT_BETWEEN", "TEXT_CONTAINS", "TEXT_NOT_CONTAINS", "TEXT_EQ", "TEXT_NOT_EQ", "TEXT_IS_EMAIL", "TEXT_IS_URL", "DATE_EQ", "DATE_BEFORE", "DATE_AFTER", "DATE_ON_OR_BEFORE", "DATE_ON_OR_AFTER", "DATE_BETWEEN", "DATE_NOT_BETWEEN", "DATE_NOT_EQ", "DATE_IS_VALID", "BLANK", "NOT_BLANK", "BOOLEAN"]).describe("Type of validation rule to apply. Required when mode='SET'. Dropdown types: 'ONE_OF_LIST' (dropdown from list), 'ONE_OF_RANGE' (dropdown from range). Number validations: 'NUMBER_GREATER', 'NUMBER_GREA").optional(),
    condition_values: z.array(z.string()).describe("Generic list of condition values for validation types that require specific values (e.g., NUMBER_GREATER requires one value, NUMBER_BETWEEN requires two values, TEXT_CONTAINS requires one value). For").optional(),
    end_column_index: z.number().int().describe("Ending column index (0-based, exclusive) for the validation range. To apply to column A only, use start_column_index=0 and end_column_index=1."),
    start_column_index: z.number().int().describe("Starting column index (0-based, inclusive) for the validation range. Column A is index 0."),
    filtered_rows_included: z.boolean().describe("Whether to apply validation to rows hidden by filters. Default is false. Set to true to ensure validation applies to both visible and filtered rows.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.setDataValidationRule(input),
});

const sortRange = tool({
  description: "Sorts data within a specified range in a Google Sheet based on one or more sort criteria. Use this action when you need to reorder rows in a range by column values, with support for multi-level (cascading) sorts.",
  inputSchema: z.object({
    range: z.record(z.string(), z.unknown()).describe("The range to sort. All cells in this range will be reordered based on the sort specifications."),
    sortSpecs: z.array(z.unknown()).describe("The sort order per column. Later specifications are used when values are equal in the earlier specifications (cascading sort). At least one sort specification is required."),
    responseRanges: z.array(z.string()).describe("Limits the ranges included in the response spreadsheet. Meaningful only if includeSpreadsheetInResponse is true.").optional(),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet."),
    responseIncludeGridData: z.boolean().describe("True if grid data should be returned. Meaningful only if includeSpreadsheetInResponse is true.").optional(),
    includeSpreadsheetInResponse: z.boolean().describe("Determines if the updated spreadsheet resource appears in the response. Default is false.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.sortRange(input),
});

const copySheetTo = tool({
  description: "Tool to copy a single sheet from a spreadsheet to another spreadsheet. Use when you need to duplicate a sheet into a different spreadsheet.",
  inputSchema: z.object({
    sheet_id: z.number().int().describe("The ID of the sheet to copy."),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet containing the sheet to copy."),
    destination_spreadsheet_id: z.string().describe("The ID of the spreadsheet to copy the sheet to."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.copySheetTo(input),
});

const appendValues = tool({
  description: "Tool to append values to a spreadsheet. Use when you need to add new data to the end of an existing table in a Google Sheet.",
  inputSchema: z.object({
    range: z.string().describe("A1 notation range used to locate a logical table. New rows are appended after the last row of that table within this range. First call GOOGLESHEETS_GET_SHEET_NAMES with this exact spreadsheet_id and u"),
    values: z.array(z.unknown()).describe("2D array of values to append. Typically, each inner list is a ROW (majorDimension=ROWS). Use null/None for empty cells."),
    spreadsheetId: z.string().describe("The spreadsheet ID (typically 44 characters containing letters, numbers, hyphens, and underscores). Found in the URL between /d/ and /edit. NOT the sheet name (tab name) - that belongs in the 'range'"),
    majorDimension: z.enum(["ROWS", "COLUMNS"]).describe("How to interpret the 2D values array. Use ROWS for row-wise data (most common for appends). Use COLUMNS for column-wise data. Example: if A1=1,B1=2,A2=3,B2=4 then majorDimension=ROWS yields [[1,2],[3,").optional(),
    insertDataOption: z.enum(["OVERWRITE", "INSERT_ROWS"]).describe("How the input data should be inserted.").optional(),
    valueInputOption: z.enum(["RAW", "USER_ENTERED"]).describe("How the input data should be interpreted."),
    includeValuesInResponse: z.boolean().describe("Determines if the update response should include the values of the cells that were appended. By default, responses do not include the updated values.").optional(),
    responseValueRenderOption: z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).describe("Determines how values in the response should be rendered. The default render option is FORMATTED_VALUE.").optional(),
    responseDateTimeRenderOption: z.enum(["SERIAL_NUMBER", "FORMATTED_STRING"]).describe("Determines how dates, times, and durations in the response should be rendered. This is ignored if responseValueRenderOption is FORMATTED_VALUE. The default dateTime render option is SERIAL_NUMBER.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.appendValues(input),
});

const batchClearValues = tool({
  description: "Tool to clear one or more ranges of values from a spreadsheet. Use when you need to remove data from specific cells or ranges while keeping formatting and other properties intact.",
  inputSchema: z.object({
    ranges: z.array(z.string()).describe("The ranges to clear, in A1 notation (e.g., 'Sheet1!A1:B2') or R1C1 notation. Each range should be a clean string without surrounding brackets or extra quotes. Valid examples: 'Sheet1!A1:B2', 'A1:Z100'"),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet to update. Can be either a spreadsheet ID or a full Google Sheets URL (the ID will be extracted automatically)."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.batchClearValues(input),
});

const batchGetByDataFilter = tool({
  description: "Retrieves one or more ranges of values from a Google Spreadsheet using data filters. Each filter specifies an A1 range or a grid range.",
  inputSchema: z.object({
    dataFilters: z.array(z.unknown()).describe("Required. An array of data filter objects used to match ranges of values to retrieve. Each filter can specify either 'a1Range' (e.g., 'Sheet1!A1:B5') or 'gridRange'. Must be provided as a list, e.g.,"),
    spreadsheetId: z.string().describe("The ID of the spreadsheet to retrieve data from. This is the unique identifier found in the spreadsheet URL (e.g., in 'https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit', the ID is the SPREAD"),
    majorDimension: z.enum(["ROWS", "COLUMNS"]).describe("The major dimension that results should use. For example, if the spreadsheet data is: A1=1,B1=2,A2=3,B2=4, then a request that selects that range and sets majorDimension=ROWS returns [[1,2],[3,4]], wh").optional(),
    valueRenderOption: z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).describe("How values should be represented in the output. The default render option is FORMATTED_VALUE.").optional(),
    dateTimeRenderOption: z.enum(["SERIAL_NUMBER", "FORMATTED_STRING"]).describe("How dates, times, and durations should be represented in the output. This is ignored if valueRenderOption is FORMATTED_VALUE. The default dateTime render option is SERIAL_NUMBER.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.batchGetByDataFilter(input),
});

const updateChart = tool({
  description: "Updates an existing chart in a Google Sheets spreadsheet by replacing its chart specification. The specification can change its title, chart type, data ranges, colors, axes, and other visual settings without moving or re",
  inputSchema: z.object({
    chart_id: z.number().int().describe("The unique numeric identifier of the chart to update within the spreadsheet. This is the chartId value returned when the chart was created or can be retrieved using the 'Get Spreadsheet Info' action ("),
    chart_spec: z.record(z.string(), z.unknown()).describe("The complete ChartSpec object defining the updated chart specification. This replaces the chart's existing specification but does not move or resize the chart. Must set exactly one chart type field: b"),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Sheets spreadsheet containing the chart to update. Must be the actual spreadsheet ID from the URL (e.g., '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'), NOT the sp"),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateChart(input),
});

const updateDimensionProperties = tool({
  description: "Tool to hide/unhide rows or columns and set row heights or column widths. Use when you need to change visibility or pixel sizing of dimensions in a Google Sheet.",
  inputSchema: z.object({
    sheet_id: z.number().int().describe("The numeric ID of the sheet (tab). Either sheet_id or sheet_name must be provided. If both are provided, sheet_name will be resolved to sheet_id and override this value.").optional(),
    dimension: z.enum(["ROWS", "COLUMNS"]).describe("Whether to update rows or columns."),
    end_index: z.number().int().describe("The zero-based end index (exclusive) of the dimension range to update. For example, to update rows 5-9, use start_index=5 and end_index=10."),
    pixel_size: z.number().int().describe("The height (for rows) or width (for columns) in pixels. Must be a positive integer. At least one of hidden_by_user or pixel_size must be provided.").optional(),
    sheet_name: z.string().describe("The name of the sheet (tab). If provided, this will be resolved to the numeric sheet_id using GOOGLESHEETS_GET_SPREADSHEET_INFO. Either sheet_id or sheet_name must be provided.").optional(),
    start_index: z.number().int().describe("The zero-based start index (inclusive) of the dimension range to update. For rows, 0 is the first row; for columns, 0 is column A."),
    hidden_by_user: z.boolean().describe("Whether to hide (true) or unhide (false) the specified rows/columns. At least one of hidden_by_user or pixel_size must be provided.").optional(),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet to update."),
    response_ranges: z.array(z.string()).describe("Limits the ranges included in the response spreadsheet (only if includeSpreadsheetInResponse is true).").optional(),
    response_include_grid_data: z.boolean().describe("Whether to include grid data in the response (only if includeSpreadsheetInResponse is true).").optional(),
    include_spreadsheet_in_response: z.boolean().describe("Whether to include the updated spreadsheet in the response.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateDimensionProperties(input),
});

const updateSheetProperties = tool({
  description: "Tool to update properties of a sheet (worksheet) within a Google Spreadsheet, such as its title, index, visibility, tab color, or grid properties. Use this when you need to modify the metadata or appearance of a specific",
  inputSchema: z.object({
    spreadsheetId: z.string().describe("The ID of the spreadsheet containing the sheet to update."),
    responseRanges: z.array(z.string()).describe("Limits the ranges included in the response spreadsheet. Meaningful only if includeSpreadsheetInResponse is true. Ranges should be in A1 notation (e.g., 'Sheet1!A1:B2').").optional(),
    updateSheetProperties: z.record(z.string(), z.unknown()).describe("The details of the sheet properties to update."),
    responseIncludeGridData: z.boolean().describe("True if grid data should be returned. Meaningful only if includeSpreadsheetInResponse is true. When true, the response will include cell data for the specified ranges.").optional(),
    includeSpreadsheetInResponse: z.boolean().describe("Determines if the update response should include the spreadsheet resource. When true, the response will include the full updated spreadsheet.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateSheetProperties(input),
});

const updateSpreadsheetProperties = tool({
  description: "Tool to update SPREADSHEET-LEVEL properties such as the spreadsheet's title, locale, time zone, or auto-recalculation settings. Use when you need to modify the overall configuration of a Google Spreadsheet. NOTE: To upda",
  inputSchema: z.object({
    fields: z.string().describe("Field mask specifying which properties to update (comma-separated for multiple fields). Supports nested paths using dot notation (e.g., 'iterativeCalculationSettings.maxIterations') per Protocol Buffe"),
    properties: z.record(z.string(), z.unknown()).describe("The spreadsheet-level properties to update (e.g., title, locale, timeZone, autoRecalc). At least one field within properties must be set. NOTE: To update individual sheet/tab properties (like renaming"),
    spreadsheetId: z.string().describe("The ID of the spreadsheet to update."),
    responseRanges: z.array(z.string()).describe("Limits the ranges included in the response spreadsheet. Only meaningful if includeSpreadsheetInResponse is true. Ranges should be in A1 notation (e.g., 'Sheet1!A1:B2').").optional(),
    responseIncludeGridData: z.boolean().describe("Determines if grid data (cell values) should be included in the response. Only meaningful if includeSpreadsheetInResponse is true. When true, the response will include cell data for the specified rang").optional(),
    includeSpreadsheetInResponse: z.boolean().describe("Determines if the update response should include the full spreadsheet resource. When true, the response will include the entire updated spreadsheet with all sheets, properties, and metadata.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateSpreadsheetProperties(input),
});

const batchUpdateValues = tool({
  description: "Tool to set values in one or more ranges of a spreadsheet. Use when you need to update multiple ranges in a single operation for better performance.",
  inputSchema: z.object({
    data: z.array(z.unknown()).describe("The new values to apply to the spreadsheet. Each ValueRange specifies a range and the values to write to that range. Multiple ranges can be updated in a single request."),
    spreadsheet_id: z.string().describe("The ID of the spreadsheet to update. This ID can be found in the URL of the spreadsheet (e.g., https://docs.google.com/spreadsheets/d/{spreadsheet_id}/edit). Must be a valid Google Sheets spreadsheet"),
    valueInputOption: z.enum(["INPUT_VALUE_OPTION_UNSPECIFIED", "RAW", "USER_ENTERED"]).describe("How the input data should be interpreted. RAW: Values are stored exactly as entered, without parsing. USER_ENTERED: Values are parsed as if typed by a user (numbers stay numbers, strings prefixed with"),
    includeValuesInResponse: z.boolean().describe("Determines if the update response should include the values of the cells that were updated. By default, responses do not include the updated values.").optional(),
    responseValueRenderOption: z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).describe("Determines how values in the response should be rendered. Only used if includeValuesInResponse is true. FORMATTED_VALUE (default): Values are formatted as displayed in the UI. UNFORMATTED_VALUE: Value").optional(),
    responseDateTimeRenderOption: z.enum(["SERIAL_NUMBER", "FORMATTED_STRING"]).describe("Determines how dates, times, and durations in the response should be rendered. Only used if includeValuesInResponse is true. SERIAL_NUMBER (default): Dates are returned as numbers. FORMATTED_STRING: D").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.batchUpdateValues(input),
});

const upsertRows = tool({
  description: "Upserts rows in a Google Sheet by matching a key column: updates matching rows and appends new ones. It maps columns by header name, adds missing columns, and supports partial updates.",
  inputSchema: z.object({
    rows: z.array(z.unknown()).describe("2D array of data rows to upsert. IMPORTANT: If 'headers' is NOT provided, the FIRST row is treated as column headers and remaining rows as data - so you need at least 2 rows (1 header + 1 data). If 'h"),
    headers: z.array(z.string()).describe("List of column names for the data. These will be matched against sheet headers. If a column doesn't exist in the sheet, it will be added automatically. Order doesn't need to match sheet order. Can be").optional(),
    keyColumn: z.string().describe("The column NAME (header text) to use as unique identifier for matching rows. Must be an actual header name from the sheet (e.g., 'Email', 'Lead ID', 'SKU'), NOT a column letter (e.g., 'A', 'B', 'C').").optional(),
    sheetName: z.string().describe("The name of the sheet/tab within the spreadsheet. Note: Google Sheets creates default sheets with localized names based on account language (e.g., 'Sheet1' for English, '工作表1' for Chinese, 'Hoja1' for"),
    strictMode: z.boolean().describe("Controls how rows with mismatched column counts are handled. When True (default), an error is returned if any row has more values than headers - the error message shows exactly which rows are affected").optional(),
    tableStart: z.string().describe("Cell where the table starts (where headers are located). Defaults to 'A1'. Use this if your table is offset (e.g., 'C5', 'D10').").optional(),
    spreadsheetId: z.string().describe("The ID of the spreadsheet. Must be a non-empty string, typically a 44-character alphanumeric string found in the spreadsheet URL."),
    key_column_index: z.unknown().describe("The 0-based column index to use as unique identifier for matching rows. Alternative to 'key_column' - will be converted to column name using headers. If neither 'key_column' nor 'key_column_index' is").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.upsertRows(input),
});

const getValues = tool({
  description: "Returns a range of values from a spreadsheet. Use when you need to read data from specific cells or ranges in a Google Sheet.",
  inputSchema: z.object({
    range: z.string().describe("The A1 notation or R1C1 notation of the range to retrieve values from. If the sheet name contains spaces or special characters, wrap the sheet name in single quotes (e.g., \"'My Sheet'!A1:B2\"). Without"),
    end_row: z.number().int().describe("1-based row number to stop reading at (inclusive). Use with start_row for pagination to avoid large response errors. Example: start_row=501, end_row=1000 fetches rows 501-1000.").optional(),
    start_row: z.number().int().describe("1-based row number to start reading from (inclusive). Use with end_row for pagination to avoid large response errors. Example: start_row=1, end_row=500 fetches the first 500 rows.").optional(),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Spreadsheet from which to retrieve values. This is the long alphanumeric string found in the spreadsheet URL between '/d/' and '/edit' (e.g., '1BxiMVs0XRA5nFMdKvBdB"),
    major_dimension: z.enum(["DIMENSION_UNSPECIFIED", "ROWS", "COLUMNS"]).describe("The major dimension for results.").optional(),
    next_page_token: z.string().describe("Opaque continuation returned by a preceding bounded call. Reuse the same spreadsheet, range, and render options. The token carries the exact next row and the prior response budget, so max_response_byt").optional(),
    max_response_bytes: z.number().int().describe("Maximum serialized size of this action's result, from 1 KiB through 5 MiB. When set, the action returns a row-aligned page and a next_page_token instead of risking an oversized Lambda response. Contin").optional(),
    value_render_option: z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).describe("How values should be rendered in the output. FORMATTED_VALUE: Values are calculated and formatted (default). UNFORMATTED_VALUE: Values are calculated but not formatted. FORMULA: Values are not calcula").optional(),
    date_time_render_option: z.enum(["SERIAL_NUMBER", "FORMATTED_STRING"]).describe("How dates, times, and durations should be represented in the output. SERIAL_NUMBER: Dates are returned as serial numbers (default). FORMATTED_STRING: Dates returned as formatted strings.").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getValues(input),
});

const updateValues = tool({
  description: "Sets or overwrites values in a Google Spreadsheet range, adjusting the range to fit the supplied values and potentially expanding the sheet by default. Unmatched common default sheet names may resolve to the first sheet.",
  inputSchema: z.object({
    range: z.string().describe("The A1 notation of the range to update values in (e.g., 'Sheet1!A1:C2', 'MySheet!C:C', or 'A1:D5'). Wrap sheet names containing spaces or special characters in single quotes; escape an apostrophe with"),
    values: z.array(z.unknown()).describe("The data to write. This is an array of arrays, the outer array representing all the data and each inner array representing a major dimension. Each item in the inner array corresponds with one cell."),
    spreadsheet_id: z.string().describe("The unique identifier of the Google Spreadsheet to update. This ID can be found in the URL of the spreadsheet (e.g., https://docs.google.com/spreadsheets/d/{spreadsheet_id}/edit). Must be a non-empty"),
    major_dimension: z.enum(["ROWS", "COLUMNS"]).describe("The major dimension of the values. ROWS (default) means each inner array is a row of values. COLUMNS means each inner array is a column of values. Defaults to ROWS if unspecified.").optional(),
    auto_expand_sheet: z.boolean().describe("If True (default), automatically expands the sheet's dimensions (adds columns/rows) when the target range exceeds the current grid limits. If False, the operation will fail with an error if the range").optional(),
    value_input_option: z.enum(["RAW", "USER_ENTERED"]).describe("How the input data should be interpreted. RAW: Values are stored exactly as entered, without parsing (dates, formulas, etc. remain as strings). USER_ENTERED: Values are parsed as if typed by a user (n"),
    include_values_in_response: z.boolean().describe("Determines if the update response should include the values of the cells that were updated. By default, responses do not include the updated values.").optional(),
    response_value_render_option: z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).describe("Determines how values in the response should be rendered. Only used if includeValuesInResponse is true. FORMATTED_VALUE (default): Values are formatted as displayed in the UI. UNFORMATTED_VALUE: Value").optional(),
    response_datetime_render_option: z.enum(["SERIAL_NUMBER", "FORMATTED_STRING"]).describe("Determines how dates, times, and durations in the response should be rendered. Only used if includeValuesInResponse is true. SERIAL_NUMBER (default): Dates are returned as numbers. FORMATTED_STRING: D").optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateValues(input),
});

/** Only offered while the user has their Google Sheets connected. */
export const sheetsTools = {
  sheets_add_sheet: addSheet,
  sheets_aggregate_column_data: aggregateColumnData,
  sheets_append_dimension: appendDimension,
  sheets_auto_resize_dimensions: autoResizeDimensions,
  sheets_batch_clear_values_by_data_filter: batchClearValuesByDataFilter,
  sheets_batch_get: batchGet,
  sheets_batch_update_values_by_data_filter: batchUpdateValuesByDataFilter,
  sheets_clear_basic_filter: clearBasicFilter,
  sheets_clear_values: clearValues,
  sheets_create_chart: createChart,
  sheets_create_spreadsheet: createSpreadsheet,
  sheets_create_column: createColumn,
  sheets_create_row: createRow,
  sheets_delete_chart: deleteChart,
  sheets_delete_dimension: deleteDimension,
  sheets_delete_sheet: deleteSheet,
  sheets_export_drive_file: exportDriveFile,
  sheets_export_sheet_as_pdf: exportSheetAsPdf,
  sheets_find_replace: findReplace,
  sheets_format_cell: formatCell,
  sheets_get_conditional_format_rules: getConditionalFormatRules,
  sheets_get_data_validation_rules: getDataValidationRules,
  sheets_get_drive_file_metadata: getDriveFileMetadata,
  sheets_get_sheet_names: getSheetNames,
  sheets_get_spreadsheet_by_data_filter: getSpreadsheetByDataFilter,
  sheets_get_spreadsheet_info: getSpreadsheetInfo,
  sheets_insert_dimension: insertDimension,
  sheets_list_charts: listCharts,
  sheets_list_drive_changes: listDriveChanges,
  sheets_lookup_row: lookupRow,
  sheets_move_chart: moveChart,
  sheets_move_spreadsheet_to_folder: moveSpreadsheetToFolder,
  sheets_mutate_conditional_format_rules: mutateConditionalFormatRules,
  sheets_search_developer_metadata: searchDeveloperMetadata,
  sheets_search_spreadsheets: searchSpreadsheets,
  sheets_set_basic_filter: setBasicFilter,
  sheets_set_data_validation_rule: setDataValidationRule,
  sheets_sort_range: sortRange,
  sheets_copy_sheet_to: copySheetTo,
  sheets_append_values: appendValues,
  sheets_batch_clear_values: batchClearValues,
  sheets_batch_get_by_data_filter: batchGetByDataFilter,
  sheets_update_chart: updateChart,
  sheets_update_dimension_properties: updateDimensionProperties,
  sheets_update_sheet_properties: updateSheetProperties,
  sheets_update_spreadsheet_properties: updateSpreadsheetProperties,
  sheets_batch_update_values: batchUpdateValues,
  sheets_upsert_rows: upsertRows,
  sheets_get_values: getValues,
  sheets_update_values: updateValues,
};
