import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { sheetsAccessSchema } from "./sheets-access.ts";

const LONGEST_SUBJECT = 60;
/** More than a person would look through on a card. */
const MOST_ROWS = 1_000;

export function sheetsSubjectOf(key: string) {
  return (input: Record<string, unknown>): string | null => {
    const value = input[key];
    if (typeof value !== "string") return null;
    const trimmed = value.trim().replace(/\s+/g, " ");
    return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
  };
}

const spreadsheetId = z.string().trim().min(1).max(200).describe("The ID of the spreadsheet, from `sheets_search_spreadsheets`.");
const title = z.string().trim().min(1).max(300);
const tabId = z.number().int().min(0).describe("The number of the tab, `sheetId` in `sheets_get_spreadsheet_info`. It is not its place.");
const tabName = z.string().trim().min(1).max(300).describe("The name of the tab, from `sheets_get_sheet_names`.");
const cells = z.string().trim().min(1).max(500).describe("Cells with the name of the tab, such as `Bills!A1:C20`.");
const dimension = z.enum(["ROWS", "COLUMNS"]);
/** Google counts from 0, and people from 1. */
const first = z.number().int().min(0).describe("The first row or column, from 0: row 1 and column A are 0.");
const last = z.number().int().min(1).describe("The one after the last, from 0. For rows 2 to 5 it is 5.");
const grid = z.object({
  sheetId: tabId,
  startRowIndex: z.number().int().min(0).optional(),
  endRowIndex: z.number().int().min(1).optional(),
  startColumnIndex: z.number().int().min(0).optional(),
  endColumnIndex: z.number().int().min(1).optional(),
});
const GRID = "Rows and columns are counted from 0, and the end is not a part of it: A1:C10 has the rows 0 to 10 and the columns 0 to 3.";
const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const rows = z.array(z.array(cell)).min(1).max(MOST_ROWS).describe('The rows, each a list of cells, such as `[["Power", 1840], ["Fibre", 999]]`.');
const inputOption = z.enum(["RAW", "USER_ENTERED"]).describe("`USER_ENTERED` reads numbers, dates and formulas as if the user typed them. `RAW` keeps them as text.");
const render = z.enum(["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"]).optional().describe("How values come back: as they look, as plain numbers, or as formulas.");
const chartId = z.number().int().describe("From `sheets_list_charts`.");
const chartSpec = z.record(z.string(), z.unknown()).describe("A ChartSpec of the Google Sheets API.");

const addSheet = tool({
  description: "Add a tab (sheet) to a Google spreadsheet.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, title: title.describe("The name of the tab.") }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.addSheet(input),
});

const aggregateColumnData = tool({
  description: "Add up, average, count, or find the smallest or largest value of a column in a Google spreadsheet, for all rows or only those that fit.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    sheet_name: tabName,
    operation: z.enum(["sum", "average", "count", "min", "max", "percentage"]),
    target_column: z.string().min(1).max(300).describe("The column with the values: its letter, or its name in the first row."),
    search_column: z.string().max(300).optional().describe("Only rows where this column has `search_value`."),
    search_value: z.string().max(1_000).optional(),
    additional_filters: z.array(z.object({ column: z.string(), value: z.string() })).max(10).optional().describe("More columns with the value that they must have."),
    percentage_total: z.number().optional().describe("For `percentage`: what all of it is. The sum of the column when you leave it out."),
    has_header_row: z.boolean().optional(),
    case_sensitive: z.boolean().optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.aggregateColumnData(input),
});

const appendDimension = tool({
  description: "Add empty rows or columns at the end of a tab in a Google spreadsheet. To add data use `sheets_append_values`.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, sheet_id: tabId, dimension, length: z.number().int().min(1).max(1_000).describe("How many.") }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.appendDimension(input),
});

const autoResizeDimensions = tool({
  description: "Fit the width of columns or the height of rows in a Google spreadsheet to what is in them.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, sheet_name: tabName, dimension, start_index: first, end_index: last }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.autoResizeDimensions(input),
});

const batchGet = tool({
  description: "Read several parts of a Google spreadsheet at once.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, ranges: z.array(cells).min(1).max(20), valueRenderOption: render }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.batchGet(input),
});

const clearBasicFilter = tool({
  description: "Take the filter off a tab in a Google spreadsheet, so that all rows show again.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, sheet_id: tabId }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.clearBasicFilter(input),
});

const clearValues = tool({
  description: "Empty cells in a Google spreadsheet. How they look stays.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, range: cells }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.clearValues(input),
});

const createChart = tool({
  description: "Create a chart or diagram from data in a Google spreadsheet.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    sheet_id: tabId,
    chart_type: z.enum(["BAR", "LINE", "AREA", "COLUMN", "SCATTER", "COMBO", "STEPPED_AREA", "PIE", "HISTOGRAM"]),
    data_range: cells.describe("One block of cells, such as `Bills!A1:B12`. The first column has the names, and the others the values."),
    title: title.optional(),
    subtitle: title.optional(),
    x_axis_title: title.optional(),
    y_axis_title: title.optional(),
    legend_position: z.string().max(50).optional().describe("Such as `BOTTOM_LEGEND` or `NO_LEGEND`."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.createChart(input),
});

const createSpreadsheet = tool({
  description: "Create an empty Google spreadsheet. Gives its ID, to fill it in with `sheets_update_values`.",
  inputSchema: z.object({
    title,
    folder_id: z.string().max(200).optional().describe("The ID of the Drive folder that it goes into. My Drive when you leave it out."),
    folder_name: z.string().max(300).optional().describe("The whole name of the folder, when you do not have its ID."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.createSpreadsheet(input),
});

const place = z.number().int().min(0).optional().describe("Before which one it goes, from 0. At the start when you leave it out.");

const createColumn = tool({
  description: "Insert one empty column into a tab of a Google spreadsheet.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, sheet_name: tabName, insert_index: place }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.createColumn(input),
});

const createRow = tool({
  description: "Insert one empty row into a tab of a Google spreadsheet. To add data use `sheets_append_values`.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, sheet_name: tabName, insert_index: place }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.createRow(input),
});

const deleteChart = tool({
  description: "Delete a chart from a Google spreadsheet. The data stays.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, chart_id: chartId }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.deleteChart(input),
});

const deleteDimension = tool({
  description: "Delete whole rows or columns from a tab of a Google spreadsheet, with all that is in them.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, sheet_name: tabName, dimension, start_index: first, end_index: last }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.deleteDimension(input),
});

const deleteSheet = tool({
  description: "Delete a tab (sheet) of a Google spreadsheet, with all that is in it.",
  inputSchema: z.object({ spreadsheetId, sheetId: tabId }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.deleteSheet(input),
});

const exportDriveFile = tool({
  description: "Gives you all that is in a spreadsheet, in words: use the XLSX type for all sheets, or text/csv for the first one. For a part of it, read the cells. It does not give the user a file: for that, tell them to open the spreadsheet and choose File, Download.",
  inputSchema: z.object({
    file_id: spreadsheetId,
    mime_type: z.enum(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/pdf", "text/csv"]),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.exportDriveFile(input),
});

const exportSheetAsPdf = tool({
  description: "Gives you what one sheet or a range says when it is a PDF, page by page. Use it only when the pages matter. It does not give the user a file: for that, tell them to open the spreadsheet and choose File, Download, PDF.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    sheet_id: tabId,
    portrait: z.boolean().optional().describe("False for a wide page."),
    fit_to_width: z.boolean().optional(),
    show_gridlines: z.boolean().optional(),
    repeat_frozen_rows: z.boolean().optional(),
    start_row_index: z.number().int().min(0).optional().describe(`Only a part of the tab. ${GRID}`),
    end_row_index: z.number().int().min(1).optional(),
    start_column_index: z.number().int().min(0).optional(),
    end_column_index: z.number().int().min(1).optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.exportSheetAsPdf(input),
});

const findReplace = tool({
  description: "Find and replace words in the cells of a Google spreadsheet, in one tab or in all of them.",
  inputSchema: z.object({
    spreadsheetId,
    find: z.string().min(1).max(5_000),
    replace: z.string().max(20_000).describe("What takes its place. Empty to delete it."),
    sheetName: tabName.optional().describe("Only in this tab. Give either this or `allSheets`."),
    allSheets: z.boolean().optional().describe("True for all tabs."),
    matchCase: z.boolean().optional().describe("True to tell small and capital letters apart."),
    matchEntireCell: z.boolean().optional().describe("True when nothing else may be in the cell."),
    searchByRegex: z.boolean().optional().describe("True when `find` is a regular expression."),
    includeFormulas: z.boolean().optional().describe("True to look into formulas too."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.findReplace(input),
});

const colour = z.string().regex(/^#?[0-9a-f]{6}$/i).optional().describe("Six hexadecimal digits, such as FF0000 for red.");

const formatCell = tool({
  description: "Format cells of a Google spreadsheet: bold, italic, colours, size, borders, how numbers and dates look, and where the text stands.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    sheet_name: tabName,
    range: z.string().trim().min(1).max(100).describe("The cells without the name of the tab, such as `A1:C1`."),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
    strikethrough: z.boolean().optional(),
    fontSize: z.number().int().min(6).max(72).optional(),
    font_family: z.string().max(100).optional(),
    text_color: colour,
    background_color: colour,
    border_color: colour,
    border_style: z.enum(["DOTTED", "DASHED", "SOLID", "SOLID_MEDIUM", "SOLID_THICK", "NONE", "DOUBLE"]).optional(),
    horizontal_alignment: z.enum(["LEFT", "CENTER", "RIGHT"]).optional(),
    vertical_alignment: z.enum(["TOP", "MIDDLE", "BOTTOM"]).optional(),
    wrap_strategy: z.enum(["OVERFLOW_CELL", "CLIP", "WRAP"]).optional().describe("What happens to text that is longer than the cell."),
    number_format_type: z.enum(["TEXT", "NUMBER", "PERCENT", "CURRENCY", "DATE", "TIME", "DATE_TIME", "SCIENTIFIC"]).optional(),
    number_format_pattern: z.string().max(100).optional().describe("Such as `₹#,##0.00` or `dd mmm yyyy`."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.formatCell(input),
});

const getConditionalFormatRules = tool({
  description: "List the rules that colour cells by their value in a Google spreadsheet, with their places, before you change one.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, sheet_title: tabName.optional() }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getConditionalFormatRules(input),
});

const getDataValidationRules = tool({
  description: "List the dropdowns and other rules for what can be entered in a Google spreadsheet.",
  inputSchema: z.object({ spreadsheetId, sheetTitle: tabName.optional(), ranges: z.array(cells).max(20).optional() }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getDataValidationRules(input),
});

const getDriveFileMetadata = tool({
  description: "Get details of a Google spreadsheet as a file, such as its owner, its link and when it was changed.",
  inputSchema: z.object({ fileId: spreadsheetId, fields: z.string().max(500).optional().describe("Such as `id,name,modifiedTime,webViewLink`.") }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getDriveFileMetadata(input),
});

const getSheetNames = tool({
  description: "List the names of all tabs of a Google spreadsheet.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, exclude_hidden: z.boolean().optional() }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getSheetNames(input),
});

const getSpreadsheetInfo = tool({
  description: "Get the tabs of a Google spreadsheet with their numbers, sizes and names. To read cells use `sheets_get_values`.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, fields: z.string().max(500).optional().describe("Only these fields, such as `sheets.properties`.") }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getSpreadsheetInfo(input),
});

const insertDimension = tool({
  description: "Insert several empty rows or columns at a place in a Google spreadsheet.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    insert_dimension: z.object({
      range: z.object({ sheetId: tabId, dimension, startIndex: first, endIndex: last }),
      inheritFromBefore: z.boolean().optional().describe("True when they should look like the ones before them."),
    }),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.insertDimension(input),
});

const listCharts = tool({
  description: "List the charts of a Google spreadsheet with their numbers and titles.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, include_spec: z.boolean().optional().describe("True to get how each one is made.") }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.listCharts(input),
});

const lookupRow = tool({
  description: "Find the first row of a Google spreadsheet that has a cell with exactly this text.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    query: z.string().min(1).max(1_000).describe("All of what is in the cell."),
    range: cells.optional().describe("Where to look, such as `Bills!A:D`. The first tab when you leave it out."),
    case_sensitive: z.boolean().optional(),
    value_render_option: render,
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.lookupRow(input),
});

const moveChart = tool({
  description: "Move or resize a chart in a Google spreadsheet.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    chart_id: chartId,
    anchor_sheet_id: tabId.optional().describe("The number of the tab that it goes to."),
    anchor_row_index: z.number().int().min(0).optional().describe("The row of its top left corner, from 0."),
    anchor_column_index: z.number().int().min(0).optional().describe("The column of its top left corner, from 0."),
    width_pixels: z.number().int().min(50).max(4_000).optional(),
    height_pixels: z.number().int().min(50).max(4_000).optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.moveChart(input),
});

const moveSpreadsheetToFolder = tool({
  description: "Move a Google spreadsheet to another folder in Drive.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, destination_folder_id: z.string().min(1).max(200) }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.moveSpreadsheetToFolder(input),
});

const mutateConditionalFormatRules = tool({
  description: "Add, change, delete or move a rule that colours cells of a Google spreadsheet by their value.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    sheet_id: tabId,
    operation: z.enum(["ADD", "UPDATE", "DELETE", "MOVE"]),
    rule: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        `For ADD and UPDATE, a ConditionalFormatRule of the Google Sheets API, such as \`{ "ranges": [{ "sheetId": 0, "startRowIndex": 1, "endRowIndex": 50, "startColumnIndex": 1, "endColumnIndex": 2 }], "booleanRule": { "condition": { "type": "NUMBER_GREATER", "values": [{ "userEnteredValue": "1000" }] }, "format": { "backgroundColor": { "red": 1, "green": 0.8, "blue": 0.8 } } } }\`.`,
      ),
    index: z.number().int().min(0).optional().describe("The place of the rule, from `sheets_get_conditional_format_rules`. Needed for all but ADD."),
    new_index: z.number().int().min(0).optional().describe("Its new place, for MOVE."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.mutateConditionalFormatRules(input),
});

const searchSpreadsheets = tool({
  description: "Search the user's Google spreadsheets by name, content or date. Gives their names and IDs.",
  inputSchema: z.object({
    query: z.string().max(1_000).optional().describe("Words to look for. All spreadsheets when you leave it out."),
    search_type: z.enum(["name", "content", "both"]).optional(),
    order_by: z.string().max(100).optional().describe("Such as `modifiedTime desc` or `name`."),
    max_results: z.number().int().min(1).max(100).optional(),
    page_token: z.string().max(2_000).optional().describe("The next_page_token of the page before, to go on from there."),
    created_after: z.string().max(40).optional().describe("RFC 3339 time, such as 2026-12-01T00:00:00Z."),
    modified_after: z.string().max(40).optional().describe("RFC 3339 time, such as 2026-12-01T00:00:00Z."),
    shared_with_me: z.boolean().optional().describe("True for only those that others have shared."),
    starred_only: z.boolean().optional(),
    include_trashed: z.boolean().optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.searchSpreadsheets(input),
});

const setBasicFilter = tool({
  description: "Set a filter on a table in a Google spreadsheet, so that only some rows show. Nothing is deleted.",
  inputSchema: z.object({
    spreadsheetId,
    filter: z.object({
      range: grid.describe(`The table with its first row. ${GRID}`),
      criteria: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('What is shown for a column, by its number from 0, such as `{ "2": { "hiddenValues": ["Paid"] } }`.'),
    }),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.setBasicFilter(input),
});

const setDataValidationRule = tool({
  description: "Make a dropdown or another rule for what can be entered in cells of a Google spreadsheet, or take it away.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    sheet_id: tabId,
    start_row_index: z.number().int().min(0).describe(GRID),
    end_row_index: z.number().int().min(1),
    start_column_index: z.number().int().min(0),
    end_column_index: z.number().int().min(1),
    mode: z.enum(["SET", "CLEAR"]),
    validation_type: z
      .enum([
        "ONE_OF_LIST",
        "ONE_OF_RANGE",
        "CUSTOM_FORMULA",
        "NUMBER_GREATER",
        "NUMBER_LESS",
        "NUMBER_BETWEEN",
        "TEXT_CONTAINS",
        "TEXT_IS_EMAIL",
        "DATE_IS_VALID",
        "DATE_BEFORE",
        "DATE_AFTER",
        "DATE_BETWEEN",
        "BOOLEAN",
      ])
      .optional()
      .describe("Needed for SET. `ONE_OF_LIST` is a dropdown, and `BOOLEAN` a box to tick."),
    values: z.array(z.string()).max(500).optional().describe("What can be chosen, for ONE_OF_LIST."),
    source_range_a1: cells.optional().describe("The cells with what can be chosen, for ONE_OF_RANGE."),
    formula: z.string().max(2_000).optional().describe("For CUSTOM_FORMULA."),
    condition_values: z.array(z.string()).max(2).optional().describe("The number, date or text of the other rules. Two for BETWEEN."),
    strict: z.boolean().optional().describe("True to refuse anything else, and not only warn."),
    input_message: z.string().max(500).optional().describe("What whoever fills it in gets to read."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.setDataValidationRule(input),
});

const sortRange = tool({
  description: "Sort rows of a Google spreadsheet by one or more columns.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    range: grid.describe(`The rows to sort, without the first row when that has names. ${GRID}`),
    sortSpecs: z
      .array(z.object({ dimensionIndex: z.number().int().min(0).describe("The column, from 0 for column A."), sortOrder: z.enum(["ASCENDING", "DESCENDING"]) }))
      .min(1)
      .max(5),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.sortRange(input),
});

const copySheetTo = tool({
  description: "Copy a tab of a Google spreadsheet into another spreadsheet, or into the same one to have it twice.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    sheet_id: tabId,
    destination_spreadsheet_id: z.string().min(1).max(200).describe("The ID of the spreadsheet that gets the copy."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.copySheetTo(input),
});

const appendValues = tool({
  description: "Add rows with data to the end of a table in a Google spreadsheet.",
  inputSchema: z.object({
    spreadsheetId,
    range: cells.describe("Where the table is, with the name of the tab, such as `Bills!A:C`."),
    values: rows,
    valueInputOption: inputOption,
    insertDataOption: z.enum(["OVERWRITE", "INSERT_ROWS"]).optional().describe("`INSERT_ROWS` pushes down what stands below the table."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.appendValues(input),
});

const batchClearValues = tool({
  description: "Empty several parts of a Google spreadsheet at once. How the cells look stays.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, ranges: z.array(cells).min(1).max(50) }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.batchClearValues(input),
});

const updateChart = tool({
  description: "Change a chart in a Google spreadsheet, such as its title, colours or type. Get how it is made with `sheets_list_charts` first, because all of it is replaced.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, chart_id: chartId, chart_spec: chartSpec }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateChart(input),
});

const updateDimensionProperties = tool({
  description: "Hide or show rows or columns of a Google spreadsheet, or set their height or width.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    sheet_name: tabName,
    dimension,
    start_index: first,
    end_index: last,
    hidden_by_user: z.boolean().optional().describe("True to hide them, false to show them."),
    pixel_size: z.number().int().min(1).max(2_000).optional(),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateDimensionProperties(input),
});

const updateSheetProperties = tool({
  description: "Rename, hide, show, colour or move a tab of a Google spreadsheet, or freeze its first rows or columns.",
  inputSchema: z.object({
    spreadsheetId,
    updateSheetProperties: z.object({
      properties: z.object({
        sheetId: tabId,
        title: title.optional(),
        index: z.number().int().min(0).optional().describe("Its place among the tabs, from 0."),
        hidden: z.boolean().optional(),
        gridProperties: z.object({ frozenRowCount: z.number().int().min(0).optional(), frozenColumnCount: z.number().int().min(0).optional() }).optional(),
        tabColorStyle: z.record(z.string(), z.unknown()).optional().describe('Such as `{ "rgbColor": { "red": 1 } }`.'),
      }),
      fields: z.string().min(1).max(200).describe("The names of what you change, such as `title` or `gridProperties.frozenRowCount`."),
    }),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateSheetProperties(input),
});

const updateSpreadsheetProperties = tool({
  description: "Rename a whole Google spreadsheet, or change its language or time zone.",
  inputSchema: z.object({
    spreadsheetId,
    properties: z.object({
      title: title.optional(),
      locale: z.string().max(20).optional().describe("Such as `en_IN`. It decides how numbers and dates are read."),
      timeZone: z.string().max(60).optional().describe("Such as `Asia/Kolkata`."),
    }),
    fields: z.string().min(1).max(200).describe("The names of what you change, such as `title`."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateSpreadsheetProperties(input),
});

const batchUpdateValues = tool({
  description: "Write data or formulas into several parts of a Google spreadsheet at once. What is there is overwritten.",
  inputSchema: z.object({ spreadsheet_id: spreadsheetId, data: z.array(z.object({ range: cells, values: rows })).min(1).max(50), valueInputOption: inputOption }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.batchUpdateValues(input),
});

const upsertRows = tool({
  description: "Update rows of a Google spreadsheet that have the same key, such as an order number, and add those that are not there yet.",
  inputSchema: z.object({
    spreadsheetId,
    sheetName: tabName,
    headers: z.array(z.string()).min(1).max(100).describe("The names of the columns, as they stand in the first row."),
    rows: rows.describe("The rows, with a cell for each of `headers`."),
    keyColumn: z.string().max(300).optional().describe("The name of the column that tells rows apart. The first one when you leave it out."),
    tableStart: z.string().max(20).optional().describe("The first cell of the table. A1 when you leave it out."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.upsertRows(input),
});

const getValues = tool({
  description: "Read cells of a Google spreadsheet.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    range: cells,
    value_render_option: render,
    next_page_token: z.string().max(2_000).optional().describe("From the answer before, to go on from there."),
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.getValues(input),
});

const updateValues = tool({
  description: "Write data or formulas into cells of a Google spreadsheet. What is there is overwritten.",
  inputSchema: z.object({
    spreadsheet_id: spreadsheetId,
    range: cells.describe("Where it begins, with the name of the tab, such as `Bills!A2`."),
    values: rows,
    value_input_option: inputOption,
  }),
  contextSchema: sheetsAccessSchema,
  execute: (input, { context }) => context.updateValues(input),
});

/** Only offered while the user has their Google Sheets connected. */
export const sheetsTools = {
  sheets_add_sheet: addSheet,
  sheets_aggregate_column_data: aggregateColumnData,
  sheets_append_dimension: appendDimension,
  sheets_append_values: appendValues,
  sheets_auto_resize_dimensions: autoResizeDimensions,
  sheets_batch_clear_values: batchClearValues,
  sheets_batch_get: batchGet,
  sheets_batch_update_values: batchUpdateValues,
  sheets_clear_basic_filter: clearBasicFilter,
  sheets_clear_values: clearValues,
  sheets_copy_sheet_to: copySheetTo,
  sheets_create_chart: createChart,
  sheets_create_column: createColumn,
  sheets_create_row: createRow,
  sheets_create_spreadsheet: createSpreadsheet,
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
  sheets_get_spreadsheet_info: getSpreadsheetInfo,
  sheets_get_values: getValues,
  sheets_insert_dimension: insertDimension,
  sheets_list_charts: listCharts,
  sheets_lookup_row: lookupRow,
  sheets_move_chart: moveChart,
  sheets_move_spreadsheet_to_folder: moveSpreadsheetToFolder,
  sheets_mutate_conditional_format_rules: mutateConditionalFormatRules,
  sheets_search_spreadsheets: searchSpreadsheets,
  sheets_set_basic_filter: setBasicFilter,
  sheets_set_data_validation_rule: setDataValidationRule,
  sheets_sort_range: sortRange,
  sheets_update_chart: updateChart,
  sheets_update_dimension_properties: updateDimensionProperties,
  sheets_update_sheet_properties: updateSheetProperties,
  sheets_update_spreadsheet_properties: updateSpreadsheetProperties,
  sheets_update_values: updateValues,
  sheets_upsert_rows: upsertRows,
};
