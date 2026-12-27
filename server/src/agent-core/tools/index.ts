import type { ModelMessage, ToolSet } from "ai";

import { GOOGLE_MAPS_ENABLED } from "../../connectors/catalog.ts";
import { textOf } from "../runtime/messages.ts";
import { calendarQueryOf, calendarTitleOf, calendarTools } from "./calendar.ts";
import { docsSubjectOf, docsTools } from "./docs.ts";
import { driveSubjectOf, driveTools } from "./drive.ts";
import { githubQueryOf, githubRepoOf, githubTitleOrRepoOf, githubTools } from "./github.ts";
import {
  linkedinArticleTitleOf,
  linkedinCommentaryOf,
  linkedinFileNameOf,
  linkedinSubjectOf,
  linkedinTools,
} from "./linkedin.ts";
import { mapsRouteSubjectOf, mapsSubjectOf, mapsTools } from "./maps.ts";
import { sheetsSubjectOf, sheetsTools } from "./sheets.ts";
import { findAppTool } from "./find-app-tool.ts";
import { forget, forgetSubjectOf } from "./forget.ts";
import { getCurrentTime, placeOf } from "./get-current-time.ts";
import { readWebPages, sitesOf } from "./read-web-pages.ts";
import { mailChangeOf, mailTools, recipientsOf } from "./mail.ts";
import { remember, rememberSubjectOf } from "./remember.ts";
import { searchMemory, searchMemorySubjectOf } from "./search-memory.ts";
import { queryOf, searchWeb } from "./search-web.ts";
import { dropCard, endCall, sendToChat } from "./call.ts";
import { updateReminder, updateReminderSubjectOf } from "./update-reminder.ts";
import { startWork, stopWork } from "./work.ts";

export const agentTools = {
  getCurrentTime,
  searchWeb,
  readWebPages,
  startWork,
  stopWork,
  sendToChat,
  dropCard,
  endCall,
  remember,
  search_memory: searchMemory,
  forget,
  update_reminder: updateReminder,
  findAppTool,
  ...mailTools,
  ...calendarTools,
  ...driveTools,
  ...docsTools,
  ...sheetsTools,
  ...mapsTools,
  ...githubTools,
  ...linkedinTools,
} satisfies ToolSet;

export type ToolName = keyof typeof agentTools;

/** All that a helper may use. None of these changes anything. */
export const READING_TOOLS: ToolName[] = ["getCurrentTime", "searchWeb", "readWebPages"];
/** For handing over longer work. */
export const WORK_TOOLS: ToolName[] = ["startWork", "stopWork"];
export const MEMORY_TOOLS: ToolName[] = ["remember", "search_memory", "forget", "update_reminder"];
/** Only while the user has their Gmail connected. */
export const MAIL_TOOLS = Object.keys(mailTools) as (keyof typeof mailTools)[];
/** Only while the user has their Google Calendar connected. */
export const CALENDAR_TOOLS = Object.keys(calendarTools) as (keyof typeof calendarTools)[];
/** Only while the user has their Google Drive connected. */
export const DRIVE_TOOLS = Object.keys(driveTools) as (keyof typeof driveTools)[];
/** Only while the user has their Google Docs connected. */
export const DOCS_TOOLS = Object.keys(docsTools) as (keyof typeof docsTools)[];
/** Only while the user has their Google Sheets connected. */
export const SHEETS_TOOLS = Object.keys(sheetsTools) as (keyof typeof sheetsTools)[];
/** Only while the user has their Google Maps connected. */
export const MAPS_TOOLS = Object.keys(mapsTools) as (keyof typeof mapsTools)[];
/** Only while the user has their GitHub connected. */
export const GITHUB_TOOLS = Object.keys(githubTools) as (keyof typeof githubTools)[];
/** Only while the user has their LinkedIn connected. */
export const LINKEDIN_TOOLS = Object.keys(linkedinTools) as (keyof typeof linkedinTools)[];
/** Only while the user is on a voice call. */
export const LINE_TOOLS: ToolName[] = ["sendToChat", "dropCard", "endCall"];
/**
 * What Dolphin may use of the user's apps on a call. All of them would be some 200, and with that many it takes longer
 * to answer and picks the wrong one more often. These are what people ask for on the phone, and the chat has the rest.
 */
export const LOOKING_ON_A_CALL: ToolName[] = [
  "search_mail",
  "read_mail",
  "list_events",
  "find_free_slots",
  "drive_find_file",
  "docs_search_documents",
  "docs_get_document_plaintext",
  "sheets_search_spreadsheets",
  "sheets_get_sheet_names",
  "sheets_get_values",
  "maps_text_search",
  "maps_get_route",
  "github_find_repositories",
  "github_list_pull_requests",
  "github_get_issue",
  "linkedin_get_my_info",
];
/** The user approves these on their screen. */
export const CHANGING_ON_A_CALL: ToolName[] = [
  "send_mail",
  "reply_mail",
  "forward_mail",
  "organize_mail",
  "create_event",
  "patch_event",
  "delete_event",
  "drive_create_permission",
  "docs_create_document_markdown",
  "sheets_append_values",
  "github_create_issue",
  "linkedin_create_post",
];
export const APP_TOOLS_ON_A_CALL = [...LOOKING_ON_A_CALL, ...CHANGING_ON_A_CALL];
/** What people ask for most in the chat. When there are too many tools, these are there at once, and the others are found by a search. */
export const USUAL_APP_TOOLS: ToolName[] = [
  ...APP_TOOLS_ON_A_CALL,
  ...MAIL_TOOLS,
  "docs_update_document_markdown",
  "sheets_create_spreadsheet",
  "sheets_update_values",
  "github_create_pull_request",
];
/** The names of tools that Dolphin may write on a call when it means to use one. `remember` and `forget` are also just words. */
export const NAMES_ON_A_CALL = [...READING_TOOLS, ...WORK_TOOLS, ...MEMORY_TOOLS, ...LINE_TOOLS, ...APP_TOOLS_ON_A_CALL].filter(
  (name) => /[A-Z_]/.test(name),
);

/**
 * What each tool call is about, in a few words that the user may see. Leave out anything private: the
 * rest of a call never leaves the server. The user hears of tools that are not here only from what
 * Dolphin says.
 */
const SUBJECTS: Partial<Record<ToolName, (input: Record<string, unknown>) => string | null>> = {
  getCurrentTime: placeOf,
  searchWeb: queryOf,
  readWebPages: sitesOf,
  remember: rememberSubjectOf,
  search_memory: searchMemorySubjectOf,
  forget: forgetSubjectOf,
  update_reminder: updateReminderSubjectOf,
  search_mail: queryOf,
  read_mail: () => null,
  send_mail: recipientsOf,
  reply_mail: () => null,
  forward_mail: recipientsOf,
  draft_mail: () => null,
  send_draft: () => null,
  organize_mail: mailChangeOf,
  list_events: calendarQueryOf,
  list_all_calendar_events: calendarQueryOf,
  find_events: calendarQueryOf,
  get_event: () => null,
  create_event: calendarTitleOf,
  quick_add_event: calendarTitleOf,
  update_event: calendarTitleOf,
  patch_event: calendarTitleOf,
  delete_event: () => null,
  list_event_instances: () => null,
  move_event: () => null,
  remove_event_attendee: () => null,
  check_availability: () => null,
  find_free_slots: () => null,
  list_calendars: () => null,
  get_calendar: () => null,
  create_calendar: calendarTitleOf,
  update_calendar: calendarTitleOf,
  delete_calendar: () => null,
  drive_find_file: driveSubjectOf("q"),
  drive_find_folder: driveSubjectOf("name_contains"),
  drive_get_file_metadata: () => null,
  drive_download_file: () => null,
  drive_export_workspace_file: () => null,
  drive_create_file: driveSubjectOf("name"),
  drive_create_file_from_text: driveSubjectOf("file_name"),
  drive_create_folder: driveSubjectOf("name"),
  drive_upload_file: () => null,
  drive_copy_file_advanced: driveSubjectOf("name"),
  drive_create_shortcut: driveSubjectOf("name"),
  drive_move_file: () => null,
  drive_update_file_metadata: driveSubjectOf("title"),
  drive_trash_file: () => null,
  drive_untrash_file: () => null,
  drive_list_permissions: () => null,
  drive_create_permission: () => null,
  drive_update_permission: () => null,
  drive_delete_permission: () => null,
  docs_copy_document: docsSubjectOf("title"),
  docs_create_and_populate_table: () => null,
  docs_create_document: docsSubjectOf("title"),
  docs_create_document_markdown: docsSubjectOf("title"),
  docs_create_drive_file: docsSubjectOf("name"),
  docs_create_footer: () => null,
  docs_create_footnote: () => null,
  docs_create_header: () => null,
  docs_create_named_range: docsSubjectOf("name"),
  docs_create_paragraph_bullets: () => null,
  docs_create_tab: () => null,
  docs_delete_content_range: () => null,
  docs_delete_footer: () => null,
  docs_delete_header: () => null,
  docs_delete_named_range: () => null,
  docs_delete_paragraph_bullets: () => null,
  docs_delete_tab: () => null,
  docs_delete_table_column: () => null,
  docs_delete_table_row: () => null,
  docs_export_document_as_pdf: () => null,
  docs_get_drive_file_metadata: () => null,
  docs_get_spreadsheet_values: () => null,
  docs_get_document_by_id: () => null,
  docs_get_document_end_index: () => null,
  docs_get_document_plaintext: () => null,
  docs_insert_image_in_table_cell: () => null,
  docs_insert_inline_image: () => null,
  docs_insert_page_break: () => null,
  docs_insert_table: () => null,
  docs_insert_table_column: () => null,
  docs_insert_table_row: () => null,
  docs_insert_text: () => null,
  docs_insert_text_in_table_cell: () => null,
  docs_list_drive_item_permissions: () => null,
  docs_list_spreadsheet_charts: () => null,
  docs_replace_all_text: () => null,
  docs_replace_image: () => null,
  docs_search_documents: docsSubjectOf("query"),
  docs_unmerge_table_cells: () => null,
  docs_update_document_markdown: () => null,
  docs_update_document_section_markdown: () => null,
  docs_update_document_style: () => null,
  docs_update_existing_document: () => null,
  docs_update_table_row_style: () => null,
  docs_update_tab_properties: () => null,
  docs_upload_drive_file: docsSubjectOf("name"),
  sheets_add_sheet: sheetsSubjectOf("title"),
  sheets_aggregate_column_data: () => null,
  sheets_append_dimension: () => null,
  sheets_auto_resize_dimensions: () => null,
  sheets_batch_clear_values_by_data_filter: () => null,
  sheets_batch_get: () => null,
  sheets_batch_update_values_by_data_filter: () => null,
  sheets_clear_basic_filter: () => null,
  sheets_clear_values: () => null,
  sheets_create_chart: sheetsSubjectOf("title"),
  sheets_create_spreadsheet: sheetsSubjectOf("title"),
  sheets_create_column: () => null,
  sheets_create_row: () => null,
  sheets_delete_chart: () => null,
  sheets_delete_dimension: () => null,
  sheets_delete_sheet: () => null,
  sheets_export_drive_file: () => null,
  sheets_export_sheet_as_pdf: () => null,
  sheets_find_replace: () => null,
  sheets_format_cell: () => null,
  sheets_get_conditional_format_rules: () => null,
  sheets_get_data_validation_rules: () => null,
  sheets_get_drive_file_metadata: () => null,
  sheets_get_sheet_names: () => null,
  sheets_get_spreadsheet_by_data_filter: () => null,
  sheets_get_spreadsheet_info: () => null,
  sheets_insert_dimension: () => null,
  sheets_list_charts: () => null,
  sheets_list_drive_changes: () => null,
  sheets_lookup_row: sheetsSubjectOf("query"),
  sheets_move_chart: () => null,
  sheets_move_spreadsheet_to_folder: () => null,
  sheets_mutate_conditional_format_rules: () => null,
  sheets_search_developer_metadata: () => null,
  sheets_search_spreadsheets: sheetsSubjectOf("query"),
  sheets_set_basic_filter: () => null,
  sheets_set_data_validation_rule: () => null,
  sheets_sort_range: () => null,
  sheets_copy_sheet_to: () => null,
  sheets_append_values: () => null,
  sheets_batch_clear_values: () => null,
  sheets_batch_get_by_data_filter: () => null,
  sheets_update_chart: () => null,
  sheets_update_dimension_properties: () => null,
  sheets_update_sheet_properties: () => null,
  sheets_update_spreadsheet_properties: () => null,
  sheets_batch_update_values: () => null,
  sheets_upsert_rows: () => null,
  sheets_get_values: () => null,
  sheets_update_values: () => null,
  ...(GOOGLE_MAPS_ENABLED
    ? {
        maps_text_search: mapsSubjectOf("textQuery"),
        maps_nearby_search: (input: Record<string, unknown>) => {
          const types = Array.isArray(input.includedTypes)
            ? input.includedTypes.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            : [];
          return types.length > 0 ? types.slice(0, 2).join(", ") : null;
        },
        maps_get_place_details: () => null,
        maps_get_route: mapsRouteSubjectOf,
        maps_compute_route_matrix: () => null,
        maps_geocode_address: mapsSubjectOf("address_query"),
        maps_geocode_location: () => null,
      }
    : {}),
  github_find_repositories: githubQueryOf,
  github_list_repositories: () => null,
  github_get_repository: githubRepoOf,
  github_get_repository_readme: githubRepoOf,
  github_get_repository_content: githubRepoOf,
  github_get_tree: githubRepoOf,
  github_create_or_update_file: githubRepoOf,
  github_list_commits: githubRepoOf,
  github_get_commit: githubRepoOf,
  github_create_issue: githubTitleOrRepoOf,
  github_get_issue: githubRepoOf,
  github_update_issue: githubTitleOrRepoOf,
  github_create_issue_comment: githubRepoOf,
  github_list_pull_requests: githubRepoOf,
  github_get_pull_request: githubRepoOf,
  github_create_pull_request: githubTitleOrRepoOf,
  github_create_pull_request_review: githubRepoOf,
  github_merge_pull_request: githubRepoOf,
  github_dispatch_workflow: githubRepoOf,
  github_list_workflow_runs: githubRepoOf,
  github_list_workflow_runs_for_workflow: githubRepoOf,
  github_get_workflow_run: githubRepoOf,
  github_get_workflow_run_job: githubRepoOf,
  github_download_job_logs: githubRepoOf,
  github_cancel_workflow_run: githubRepoOf,
  github_rerun_workflow: githubRepoOf,
  github_rerun_failed_jobs: githubRepoOf,
  github_rerun_job: githubRepoOf,
  github_list_workflow_run_artifacts: githubRepoOf,
  github_download_artifact: githubRepoOf,
  linkedin_who_am_i: () => null,
  linkedin_get_my_info: () => null,
  linkedin_get_person: linkedinSubjectOf("person_id"),
  linkedin_get_company_info: linkedinSubjectOf("role"),
  linkedin_create_post: linkedinCommentaryOf,
  linkedin_create_article_share: linkedinArticleTitleOf,
  linkedin_create_video_post: linkedinCommentaryOf,
  linkedin_upload_image: linkedinFileNameOf,
  linkedin_upload_video: linkedinFileNameOf,
  linkedin_upload_document: linkedinFileNameOf,
  linkedin_create_comment: () => null,
  linkedin_delete_comment: () => null,
  linkedin_delete_post: () => null,
  linkedin_get_post_content: () => null,
  linkedin_list_reactions: () => null,
  linkedin_get_share_stats: linkedinSubjectOf("organizational_entity"),
  linkedin_get_network_size: linkedinSubjectOf("organization_id"),
  linkedin_get_org_page_stats: linkedinSubjectOf("organization"),
};

/** The input is what the model wrote, so it can be anything. */
export function subjectOf(tool: string, input: unknown): string | null {
  if (!Object.hasOwn(SUBJECTS, tool) || typeof input !== "object" || input === null) return null;
  return SUBJECTS[tool as ToolName]?.(input as Record<string, unknown>) ?? null;
}

const LOOKING = /^(?:drive_|docs_|sheets_|github_|linkedin_)?(?:search|read|list|find(?!_replace)|get|check|lookup|aggregate|batch_get|download|export|who_am_i)_?/;

/** Whether a tool only looks something up, so that it does no harm to use it again. */
export function isLooking(tool: string): boolean {
  return READING_TOOLS.includes(tool as ToolName) || tool === "findAppTool" || tool.startsWith("maps_") || LOOKING.test(tool);
}

export function isHidden(tool: string): boolean {
  return !Object.hasOwn(SUBJECTS, tool);
}

/**
 * The text of a message that the user gets to see. What the model writes before it uses a tool is a draft
 * of the answer that comes after it, so showing both would say the same thing twice. Before a hidden tool,
 * such as `startWork`, it is all that the model has to say. After a search for a tool it always goes on.
 */
export function visibleTextOf(message: ModelMessage): string {
  const { role, content } = message;
  const isDraft =
    role === "assistant" &&
    typeof content !== "string" &&
    content.some((part) => part.type === "tool-call" && (!isHidden(part.toolName) || part.toolName === "findAppTool"));
  return isDraft ? "" : textOf(message);
}
