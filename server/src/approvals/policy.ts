import type {
  CALENDAR_TOOLS,
  DOCS_TOOLS,
  DRIVE_TOOLS,
  GITHUB_TOOLS,
  LINKEDIN_TOOLS,
  MAIL_TOOLS,
  MAPS_TOOLS,
  SHEETS_TOOLS,
} from "../agent-core/tools/index.ts";
import type { ConnectorId } from "../connectors/catalog.ts";

/**
 * The kinds of things that Dolphin asks about, for each app. The user can allow one for good, so each has to be
 * something that a person would decide as a whole. The words stand beside a switch under Connections.
 */
export const ACTIONS = {
  gmail: {
    send: "Send mail",
    draft: "Save drafts",
    organize: "Organize mail",
    trash: "Move mail to trash or spam",
  },
  google_calendar: {
    create: "Add events",
    invite: "Invite people",
    edit: "Change events",
    delete: "Delete events",
  },
  google_drive: {
    create: "Add files",
    edit: "Move and rename files",
    share: "Share files",
    trash: "Move files to trash",
  },
  google_docs: { create: "Create documents", edit: "Edit documents", delete: "Delete or replace text" },
  google_sheets: {
    create: "Create spreadsheets",
    edit: "Edit spreadsheets",
    share: "Copy or move to another place",
    delete: "Delete data",
  },
  google_maps: {},
  github: {
    issues: "Open and update issues",
    code: "Commit files",
    pulls: "Open and review pull requests",
    merge: "Merge pull requests",
    workflows: "Run workflows",
  },
  linkedin: { post: "Publish posts", comment: "Comment", delete: "Delete posts and comments" },
} as const satisfies Record<ConnectorId, Record<string, string>>;

type Input = Record<string, unknown>;
/** `null`: it changes nothing that anyone would notice, so nobody is asked. */
type Rule<App extends ConnectorId> = keyof (typeof ACTIONS)[App] | null | ((input: Input) => keyof (typeof ACTIONS)[App]);
type Rules<App extends ConnectorId, Tools extends readonly string[]> = Record<Tools[number], Rule<App>>;

const isInviting = ({ attendees }: Input) => Array.isArray(attendees) && attendees.length > 0;
/** Each part of `edit_docs` is named after what it does, as `deleteContentRange` is. */
const takesAway = ({ edit_docs: edits }: Input) =>
  Array.isArray(edits) && edits.some((edit) => Object.keys((edit ?? {}) as Input).some((name) => /^(?:delete(?!ParagraphBullets)|replace)/i.test(name)));

/** Every tool of every app is here. One that is added without saying what it does cannot be compiled. */
const RULES: {
  gmail: Rules<"gmail", typeof MAIL_TOOLS>;
  google_calendar: Rules<"google_calendar", typeof CALENDAR_TOOLS>;
  google_drive: Rules<"google_drive", typeof DRIVE_TOOLS>;
  google_docs: Rules<"google_docs", typeof DOCS_TOOLS>;
  google_sheets: Rules<"google_sheets", typeof SHEETS_TOOLS>;
  google_maps: Rules<"google_maps", typeof MAPS_TOOLS>;
  github: Rules<"github", typeof GITHUB_TOOLS>;
  linkedin: Rules<"linkedin", typeof LINKEDIN_TOOLS>;
} = {
  gmail: {
    search_mail: null,
    read_mail: null,
    send_mail: "send",
    reply_mail: "send",
    forward_mail: "send",
    send_draft: "send",
    draft_mail: "draft",
    organize_mail: ({ change }) => (change === "trash" || change === "mark_spam" ? "trash" : "organize"),
  },
  google_calendar: {
    list_events: null,
    list_all_calendar_events: null,
    find_events: null,
    get_event: null,
    list_event_instances: null,
    check_availability: null,
    find_free_slots: null,
    list_calendars: null,
    get_calendar: null,
    create_event: (input) => (isInviting(input) ? "invite" : "create"),
    quick_add_event: "create",
    create_calendar: "create",
    patch_event: (input) => (input.status === "cancelled" ? "delete" : isInviting(input) ? "invite" : "edit"),
    move_event: "edit",
    remove_event_attendee: "edit",
    update_calendar: "edit",
    delete_event: "delete",
    delete_calendar: "delete",
  },
  google_drive: {
    drive_find_file: null,
    drive_find_folder: null,
    drive_get_file_metadata: null,
    drive_download_file: null,
    drive_export_workspace_file: null,
    drive_list_permissions: null,
    drive_create_file: "create",
    drive_create_file_from_text: "create",
    drive_create_folder: "create",
    drive_copy_file_advanced: "create",
    drive_create_shortcut: "create",
    drive_move_file: "edit",
    drive_update_file_metadata: "edit",
    drive_untrash_file: "edit",
    drive_create_permission: "share",
    drive_update_permission: "share",
    drive_delete_permission: "share",
    drive_trash_file: "trash",
  },
  google_docs: {
    docs_export_document_as_pdf: null,
    docs_get_document_by_id: null,
    docs_get_document_end_index: null,
    docs_get_document_plaintext: null,
    docs_get_drive_file_metadata: null,
    docs_list_drive_item_permissions: null,
    docs_search_documents: null,
    docs_copy_document: "create",
    docs_create_document: "create",
    docs_create_document_markdown: "create",
    docs_create_and_populate_table: "edit",
    docs_create_footer: "edit",
    docs_create_footnote: "edit",
    docs_create_header: "edit",
    docs_create_paragraph_bullets: "edit",
    docs_create_tab: "edit",
    docs_delete_paragraph_bullets: "edit",
    docs_insert_image_in_table_cell: "edit",
    docs_insert_inline_image: "edit",
    docs_insert_page_break: "edit",
    docs_insert_table: "edit",
    docs_insert_table_column: "edit",
    docs_insert_table_row: "edit",
    docs_insert_text: "edit",
    docs_insert_text_in_table_cell: "edit",
    docs_replace_image: "edit",
    docs_update_document_style: "edit",
    docs_update_tab_properties: "edit",
    // A pattern, or nothing in place of the words, can empty the whole document.
    docs_replace_all_text: ({ search_by_regex, replace_text }) => (search_by_regex === true || replace_text === "" ? "delete" : "edit"),
    docs_update_document_section_markdown: ({ end_index }) => (end_index === undefined ? "edit" : "delete"),
    docs_update_existing_document: (input) => (takesAway(input) ? "delete" : "edit"),
    docs_update_document_markdown: "delete",
    docs_delete_content_range: "delete",
    docs_delete_footer: "delete",
    docs_delete_header: "delete",
    docs_delete_tab: "delete",
    docs_delete_table_column: "delete",
    docs_delete_table_row: "delete",
  },
  google_sheets: {
    sheets_aggregate_column_data: null,
    sheets_batch_get: null,
    sheets_export_drive_file: null,
    sheets_export_sheet_as_pdf: null,
    sheets_get_conditional_format_rules: null,
    sheets_get_data_validation_rules: null,
    sheets_get_drive_file_metadata: null,
    sheets_get_sheet_names: null,
    sheets_get_spreadsheet_info: null,
    sheets_get_values: null,
    sheets_list_charts: null,
    sheets_lookup_row: null,
    sheets_search_spreadsheets: null,
    sheets_create_spreadsheet: "create",
    sheets_add_sheet: "edit",
    sheets_append_dimension: "edit",
    sheets_append_values: "edit",
    sheets_auto_resize_dimensions: "edit",
    sheets_batch_update_values: "edit",
    sheets_clear_basic_filter: "edit",
    sheets_create_chart: "edit",
    sheets_create_column: "edit",
    sheets_create_row: "edit",
    sheets_find_replace: ({ searchByRegex, replace }) => (searchByRegex === true || replace === "" ? "delete" : "edit"),
    sheets_format_cell: "edit",
    sheets_insert_dimension: "edit",
    sheets_move_chart: "edit",
    sheets_mutate_conditional_format_rules: "edit",
    sheets_set_basic_filter: "edit",
    sheets_set_data_validation_rule: "edit",
    sheets_sort_range: "edit",
    sheets_update_chart: "edit",
    sheets_update_dimension_properties: "edit",
    sheets_update_sheet_properties: "edit",
    sheets_update_spreadsheet_properties: "edit",
    sheets_update_values: "edit",
    sheets_upsert_rows: "edit",
    // Whoever has the other place gets to see it.
    sheets_copy_sheet_to: "share",
    sheets_move_spreadsheet_to_folder: "share",
    sheets_batch_clear_values: "delete",
    sheets_clear_values: "delete",
    sheets_delete_chart: "delete",
    sheets_delete_dimension: "delete",
    sheets_delete_sheet: "delete",
  },
  google_maps: {
    maps_text_search: null,
    maps_nearby_search: null,
    maps_get_place_details: null,
    maps_get_route: null,
    maps_compute_route_matrix: null,
    maps_geocode_address: null,
    maps_geocode_location: null,
  },
  github: {
    github_find_repositories: null,
    github_list_repositories: null,
    github_get_repository: null,
    github_get_repository_readme: null,
    github_get_repository_content: null,
    github_get_tree: null,
    github_list_commits: null,
    github_get_commit: null,
    github_get_issue: null,
    github_list_pull_requests: null,
    github_get_pull_request: null,
    github_list_workflow_runs: null,
    github_list_workflow_runs_for_workflow: null,
    github_get_workflow_run: null,
    github_get_workflow_run_job: null,
    github_download_job_logs: null,
    github_list_workflow_run_artifacts: null,
    github_download_artifact: null,
    github_create_issue: "issues",
    github_update_issue: "issues",
    github_create_issue_comment: "issues",
    github_create_or_update_file: "code",
    github_create_pull_request: "pulls",
    github_create_pull_request_review: "pulls",
    github_merge_pull_request: "merge",
    github_dispatch_workflow: "workflows",
    github_cancel_workflow_run: "workflows",
    github_rerun_workflow: "workflows",
    github_rerun_failed_jobs: "workflows",
    github_rerun_job: "workflows",
  },
  linkedin: {
    linkedin_who_am_i: null,
    linkedin_get_my_info: null,
    linkedin_get_person: null,
    linkedin_get_company_info: null,
    linkedin_get_post_content: null,
    linkedin_list_reactions: null,
    linkedin_get_share_stats: null,
    linkedin_get_network_size: null,
    linkedin_get_org_page_stats: null,
    // Nobody sees it before it is in a post, but its address is opened, and that can have words of the user in it.
    linkedin_upload_video: "post",
    linkedin_create_post: "post",
    linkedin_create_article_share: "post",
    linkedin_create_video_post: "post",
    linkedin_create_comment: "comment",
    linkedin_delete_comment: "delete",
    linkedin_delete_post: "delete",
  },
};

export interface Action {
  app: ConnectorId;
  /** A key of `ACTIONS[app]`. */
  id: string;
}

/** The app that a tool is for. Null for one of no app. */
export function appOf(tool: string): ConnectorId | null {
  return (Object.keys(RULES) as ConnectorId[]).find((app) => Object.hasOwn(RULES[app], tool)) ?? null;
}

/** What a call does to an app of the user. Null when it only reads, or is no tool of an app. */
export function actionOf(tool: string, input: unknown): Action | null {
  const app = appOf(tool);
  if (!app) return null;
  const rule = (RULES[app] as Record<string, null | string | ((input: Input) => string)>)[tool] ?? null;
  const id = typeof rule === "function" ? rule((input ?? {}) as Input) : rule;
  return id === null ? null : { app, id };
}

export function labelOf({ app, id }: Action): string {
  return (ACTIONS[app] as Record<string, string>)[id] ?? id;
}

export function isAction(app: ConnectorId, id: string): boolean {
  return Object.hasOwn(ACTIONS[app], id);
}

/** What the switches under Connections show. */
export function actionsOf(app: ConnectorId, alwaysApproved: readonly string[]) {
  return Object.entries(ACTIONS[app]).map(([id, label]) => ({
    id,
    label: label as string,
    isAlwaysApproved: alwaysApproved.includes(id),
  }));
}

/** Every tool that asks, for the test that each has words of its own. */
export function toolsThatAsk(): string[] {
  return Object.values(RULES).flatMap((rules) =>
    Object.entries(rules).flatMap(([tool, rule]) => (rule === null ? [] : [tool])),
  );
}
