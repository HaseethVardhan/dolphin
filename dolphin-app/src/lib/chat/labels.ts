import type { Bubble } from '@/lib/chat/bubbles';
import type { AgentStep, Approval, AssistantMessage, ToolStep, Work } from '@/lib/chat/types';

type StepLabels = Record<ToolStep['status'], string>;

const WAITING = 'Waiting for your approval';

const TOOL_LABELS: Record<string, (subject: string | null) => StepLabels> = {
  getCurrentTime: (place) => {
    const time = place ? `the time in ${place}` : 'the time';
    return labels(`Checking ${time}`, `Checked ${time}`, `check ${time}`);
  },
  searchWeb: (query) => {
    const search = query ? `the web for “${query}”` : 'the web';
    return labels(`Searching ${search}`, `Searched ${search}`, `search ${search}`);
  },
  readWebPages: (sites) => {
    const pages = sites ?? 'a web page';
    return labels(`Reading ${pages}`, `Read ${pages}`, `read ${pages}`);
  },
  remember: (subject) => {
    const item = subject ? `“${subject}”` : 'that';
    return labels(`Saving ${item}`, `Saved ${item}`, `save ${item}`);
  },
  search_memory: (query) => {
    const what = query ? `memory for “${query}”` : 'memory';
    return labels(`Checking ${what}`, `Checked ${what}`, `check ${what}`);
  },
  forget: (subject) => {
    const what = subject ? `“${subject}”` : 'memory';
    return labels(`Forgetting ${what}`, `Forgot ${what}`, `forget ${what}`);
  },
  search_mail: (query) => {
    const search = query ? `Gmail for “${query}”` : 'Gmail';
    return labels(`Searching ${search}`, `Searched ${search}`, `search ${search}`);
  },
  read_mail: () => labels('Reading a mail', 'Read a mail', 'read the mail'),
  send_mail: (to) => sending('mail', 'Mail', to),
  reply_mail: () => labels('Answering the mail', 'Answered the mail', 'answer the mail'),
  forward_mail: (to) => labels(`Forwarding${toWhom(to)}`, `Forwarded${toWhom(to)}`, 'forward the mail'),
  draft_mail: () => labels('Saving a draft in Gmail', 'Saved a draft in Gmail', 'save the draft'),
  send_draft: () => sending('the draft', 'The draft', null),
  organize_mail: (change) =>
    MAIL_CHANGES[change ?? ''] ?? labels('Tidying up your mail', 'Tidied up your mail', 'change the mail'),
  list_events: (query) => {
    const what = query ? `events matching “${query}”` : 'calendar events';
    return labels(`Checking ${what}`, `Checked ${what}`, `check ${what}`);
  },
  list_all_calendar_events: (query) => {
    const what = query ? `calendars for “${query}”` : 'all calendars';
    return labels(`Checking ${what}`, `Checked ${what}`, `check ${what}`);
  },
  find_events: (query) => {
    const what = query ? `calendar for “${query}”` : 'calendar events';
    return labels(`Searching ${what}`, `Searched ${what}`, `search ${what}`);
  },
  get_event: () => labels('Reading event details', 'Read event details', 'read event details'),
  create_event: (title) => {
    const what = title ? `“${title}”` : 'an event';
    return labels(`Creating ${what}`, `Created ${what}`, `create ${what}`);
  },
  quick_add_event: (title) => {
    const what = title ? `“${title}”` : 'an event';
    return labels(`Adding ${what}`, `Added ${what}`, `add ${what}`);
  },
  update_event: (title) => {
    const what = title ? `“${title}”` : 'the event';
    return labels(`Updating ${what}`, `Updated ${what}`, `update ${what}`);
  },
  patch_event: (title) => {
    const what = title ? `“${title}”` : 'the event';
    return labels(`Updating ${what}`, `Updated ${what}`, `update ${what}`);
  },
  delete_event: () => labels('Deleting event', 'Deleted event', 'delete the event'),
  list_event_instances: () =>
    labels('Checking recurring event dates', 'Checked recurring event dates', 'check recurring event dates'),
  move_event: () => labels('Moving event', 'Moved event', 'move the event'),
  remove_event_attendee: () => labels('Removing attendee', 'Removed attendee', 'remove the attendee'),
  check_availability: () => labels('Checking availability', 'Checked availability', 'check availability'),
  find_free_slots: () => labels('Finding free time slots', 'Found free time slots', 'find free time slots'),
  list_calendars: () => labels('Listing calendars', 'Listed calendars', 'list calendars'),
  get_calendar: () => labels('Checking calendar details', 'Checked calendar details', 'check calendar details'),
  create_calendar: (title) => {
    const what = title ? `calendar “${title}”` : 'a calendar';
    return labels(`Creating ${what}`, `Created ${what}`, `create ${what}`);
  },
  update_calendar: (title) => {
    const what = title ? `calendar “${title}”` : 'the calendar';
    return labels(`Updating ${what}`, `Updated ${what}`, `update ${what}`);
  },
  delete_calendar: () => labels('Deleting calendar', 'Deleted calendar', 'delete the calendar'),
  update_reminder: (action) => {
    const what = action ? `reminder (${action})` : 'reminder';
    return labels(`Updating ${what}`, `Updated ${what}`, `update ${what}`);
  },
  drive_find_file: (subject) => labels(subject ? "Searching Drive files “" + subject + '”' : "Searching Drive files", subject ? "Searched Drive files “" + subject + '”' : "Searched Drive files", "search Drive files"),
  drive_find_folder: (subject) => labels(subject ? "Searching Drive folders “" + subject + '”' : "Searching Drive folders", subject ? "Searched Drive folders “" + subject + '”' : "Searched Drive folders", "search Drive folders"),
  drive_get_file_metadata: () => labels("Checking file details", "Checked file details", "check file details"),
  drive_download_file: () => labels("Downloading Drive file", "Downloaded Drive file", "download Drive file"),
  drive_export_workspace_file: () => labels("Exporting Workspace file", "Exported Workspace file", "export Workspace file"),
  drive_create_file: (subject) => labels(subject ? "Creating Drive file “" + subject + '”' : "Creating Drive file", subject ? "Created Drive file “" + subject + '”' : "Created Drive file", "create Drive file"),
  drive_create_file_from_text: (subject) => labels(subject ? "Creating text file in Drive “" + subject + '”' : "Creating text file in Drive", subject ? "Created text file in Drive “" + subject + '”' : "Created text file in Drive", "create text file in Drive"),
  drive_create_folder: (subject) => labels(subject ? "Creating Drive folder “" + subject + '”' : "Creating Drive folder", subject ? "Created Drive folder “" + subject + '”' : "Created Drive folder", "create Drive folder"),
  drive_upload_file: () => labels("Uploading file to Drive", "Uploaded file to Drive", "upload file to Drive"),
  drive_copy_file_advanced: (subject) => labels(subject ? "Copying Drive file “" + subject + '”' : "Copying Drive file", subject ? "Copied Drive file “" + subject + '”' : "Copied Drive file", "copy Drive file"),
  drive_create_shortcut: (subject) => labels(subject ? "Creating Drive shortcut “" + subject + '”' : "Creating Drive shortcut", subject ? "Created Drive shortcut “" + subject + '”' : "Created Drive shortcut", "create Drive shortcut"),
  drive_move_file: () => labels("Moving Drive file", "Moved Drive file", "move Drive file"),
  drive_update_file_metadata: (subject) => labels(subject ? "Updating file metadata “" + subject + '”' : "Updating file metadata", subject ? "Updated file metadata “" + subject + '”' : "Updated file metadata", "update file metadata"),
  drive_trash_file: () => labels("Moving file to trash", "Moved file to trash", "move file to trash"),
  drive_untrash_file: () => labels("Restoring file from trash", "Restored file from trash", "restore file from trash"),
  drive_list_permissions: () => labels("Listing file permissions", "Listed file permissions", "list file permissions"),
  drive_create_permission: () => labels("Sharing Drive file", "Shared Drive file", "share Drive file"),
  drive_update_permission: () => labels("Updating sharing permissions", "Updated sharing permissions", "update sharing permissions"),
  drive_delete_permission: () => labels("Removing sharing access", "Removed sharing access", "remove sharing access"),
  docs_copy_document: (subject) => labels(subject ? "Copying Google Doc “" + subject + '”' : "Copying Google Doc", subject ? "Copied Google Doc “" + subject + '”' : "Copied Google Doc", "copy Google Doc"),
  docs_create_and_populate_table: () => labels("Creating table in doc", "Created table in doc", "create table in doc"),
  docs_create_document: (subject) => labels(subject ? "Creating Google Doc “" + subject + '”' : "Creating Google Doc", subject ? "Created Google Doc “" + subject + '”' : "Created Google Doc", "create Google Doc"),
  docs_create_document_markdown: (subject) => labels(subject ? "Creating doc from Markdown “" + subject + '”' : "Creating doc from Markdown", subject ? "Created doc from Markdown “" + subject + '”' : "Created doc from Markdown", "create doc from Markdown"),
  docs_create_drive_file: (subject) => labels(subject ? "Creating Drive file “" + subject + '”' : "Creating Drive file", subject ? "Created Drive file “" + subject + '”' : "Created Drive file", "create Drive file"),
  docs_create_footer: () => labels("Adding footer", "Added footer", "add footer"),
  docs_create_footnote: () => labels("Adding footnote", "Added footnote", "add footnote"),
  docs_create_header: () => labels("Adding header", "Added header", "add header"),
  docs_create_named_range: (subject) => labels(subject ? "Creating named range “" + subject + '”' : "Creating named range", subject ? "Created named range “" + subject + '”' : "Created named range", "create named range"),
  docs_create_paragraph_bullets: () => labels("Adding bullet points", "Added bullet points", "add bullet points"),
  docs_create_tab: () => labels("Creating document tab", "Created document tab", "create document tab"),
  docs_delete_content_range: () => labels("Deleting document content", "Deleted document content", "delete document content"),
  docs_delete_footer: () => labels("Deleting footer", "Deleted footer", "delete footer"),
  docs_delete_header: () => labels("Deleting header", "Deleted header", "delete header"),
  docs_delete_named_range: () => labels("Deleting named range", "Deleted named range", "delete named range"),
  docs_delete_paragraph_bullets: () => labels("Removing bullet points", "Removed bullet points", "remove bullet points"),
  docs_delete_tab: () => labels("Deleting document tab", "Deleted document tab", "delete document tab"),
  docs_delete_table_column: () => labels("Deleting table column", "Deleted table column", "delete table column"),
  docs_delete_table_row: () => labels("Deleting table row", "Deleted table row", "delete table row"),
  docs_export_document_as_pdf: () => labels("Exporting doc as PDF", "Exported doc as PDF", "export doc as PDF"),
  docs_get_drive_file_metadata: () => labels("Checking doc metadata", "Checked doc metadata", "check doc metadata"),
  docs_get_spreadsheet_values: () => labels("Reading spreadsheet values", "Read spreadsheet values", "read spreadsheet values"),
  docs_get_document_by_id: () => labels("Reading Google Doc", "Read Google Doc", "read Google Doc"),
  docs_get_document_end_index: () => labels("Checking doc length", "Checked doc length", "check doc length"),
  docs_get_document_plaintext: () => labels("Reading doc text", "Read doc text", "read doc text"),
  docs_insert_image_in_table_cell: () => labels("Inserting image in table", "Inserted image in table", "insert image in table"),
  docs_insert_inline_image: () => labels("Inserting image in doc", "Inserted image in doc", "insert image in doc"),
  docs_insert_page_break: () => labels("Inserting page break", "Inserted page break", "insert page break"),
  docs_insert_table: () => labels("Inserting table", "Inserted table", "insert table"),
  docs_insert_table_column: () => labels("Inserting table column", "Inserted table column", "insert table column"),
  docs_insert_table_row: () => labels("Inserting table row", "Inserted table row", "insert table row"),
  docs_insert_text: () => labels("Inserting text in doc", "Inserted text in doc", "insert text in doc"),
  docs_insert_text_in_table_cell: () => labels("Updating table cell", "Updated table cell", "update table cell"),
  docs_list_drive_item_permissions: () => labels("Listing doc permissions", "Listed doc permissions", "list doc permissions"),
  docs_list_spreadsheet_charts: () => labels("Listing spreadsheet charts", "Listed spreadsheet charts", "list spreadsheet charts"),
  docs_replace_all_text: () => labels("Replacing text in doc", "Replaced text in doc", "replace text in doc"),
  docs_replace_image: () => labels("Replacing image in doc", "Replaced image in doc", "replace image in doc"),
  docs_search_documents: (subject) => labels(subject ? "Searching Google Docs “" + subject + '”' : "Searching Google Docs", subject ? "Searched Google Docs “" + subject + '”' : "Searched Google Docs", "search Google Docs"),
  docs_unmerge_table_cells: () => labels("Unmerging table cells", "Unmerged table cells", "unmerge table cells"),
  docs_update_document_markdown: () => labels("Updating doc from Markdown", "Updated doc from Markdown", "update doc from Markdown"),
  docs_update_document_section_markdown: () => labels("Updating doc section", "Updated doc section", "update doc section"),
  docs_update_document_style: () => labels("Updating doc style", "Updated doc style", "update doc style"),
  docs_update_existing_document: () => labels("Updating Google Doc", "Updated Google Doc", "update Google Doc"),
  docs_update_table_row_style: () => labels("Updating table row style", "Updated table row style", "update table row style"),
  docs_update_tab_properties: () => labels("Updating tab properties", "Updated tab properties", "update tab properties"),
  docs_upload_drive_file: (subject) => labels(subject ? "Uploading file to Drive “" + subject + '”' : "Uploading file to Drive", subject ? "Uploaded file to Drive “" + subject + '”' : "Uploaded file to Drive", "upload file to Drive"),
  sheets_add_sheet: (subject) => labels(subject ? "Adding worksheet tab “" + subject + '”' : "Adding worksheet tab", subject ? "Added worksheet tab “" + subject + '”' : "Added worksheet tab", "add worksheet tab"),
  sheets_aggregate_column_data: () => labels("Aggregating column data", "Aggregated column data", "aggregate column data"),
  sheets_append_dimension: () => labels("Appending rows or columns", "Appended rows or columns", "append rows or columns"),
  sheets_auto_resize_dimensions: () => labels("Resizing rows or columns", "Resized rows or columns", "resize rows or columns"),
  sheets_batch_clear_values_by_data_filter: () => labels("Clearing filtered values", "Cleared filtered values", "clear filtered values"),
  sheets_batch_get: () => labels("Reading spreadsheet ranges", "Read spreadsheet ranges", "read spreadsheet ranges"),
  sheets_batch_update_values_by_data_filter: () => labels("Updating filtered values", "Updated filtered values", "update filtered values"),
  sheets_clear_basic_filter: () => labels("Clearing basic filter", "Cleared basic filter", "clear basic filter"),
  sheets_clear_values: () => labels("Clearing cell values", "Cleared cell values", "clear cell values"),
  sheets_create_chart: (subject) => labels(subject ? "Creating chart “" + subject + '”' : "Creating chart", subject ? "Created chart “" + subject + '”' : "Created chart", "create chart"),
  sheets_create_spreadsheet: (subject) => labels(subject ? "Creating Google Sheet “" + subject + '”' : "Creating Google Sheet", subject ? "Created Google Sheet “" + subject + '”' : "Created Google Sheet", "create Google Sheet"),
  sheets_create_column: () => labels("Inserting spreadsheet column", "Inserted spreadsheet column", "insert spreadsheet column"),
  sheets_create_row: () => labels("Inserting spreadsheet row", "Inserted spreadsheet row", "insert spreadsheet row"),
  sheets_delete_chart: () => labels("Deleting chart", "Deleted chart", "delete chart"),
  sheets_delete_dimension: () => labels("Deleting rows or columns", "Deleted rows or columns", "delete rows or columns"),
  sheets_delete_sheet: () => labels("Deleting worksheet tab", "Deleted worksheet tab", "delete worksheet tab"),
  sheets_export_drive_file: () => labels("Exporting spreadsheet", "Exported spreadsheet", "export spreadsheet"),
  sheets_export_sheet_as_pdf: () => labels("Exporting sheet as PDF", "Exported sheet as PDF", "export sheet as PDF"),
  sheets_find_replace: () => labels("Finding and replacing cells", "Found and replaced cells", "find and replace cells"),
  sheets_format_cell: () => labels("Formatting cells", "Formatted cells", "format cells"),
  sheets_get_conditional_format_rules: () => labels("Reading format rules", "Read format rules", "read format rules"),
  sheets_get_data_validation_rules: () => labels("Reading validation rules", "Read validation rules", "read validation rules"),
  sheets_get_drive_file_metadata: () => labels("Checking spreadsheet metadata", "Checked spreadsheet metadata", "check spreadsheet metadata"),
  sheets_get_sheet_names: () => labels("Listing worksheet tabs", "Listed worksheet tabs", "list worksheet tabs"),
  sheets_get_spreadsheet_by_data_filter: () => labels("Reading filtered spreadsheet", "Read filtered spreadsheet", "read filtered spreadsheet"),
  sheets_get_spreadsheet_info: () => labels("Checking spreadsheet info", "Checked spreadsheet info", "check spreadsheet info"),
  sheets_insert_dimension: () => labels("Inserting rows or columns", "Inserted rows or columns", "insert rows or columns"),
  sheets_list_charts: () => labels("Listing spreadsheet charts", "Listed spreadsheet charts", "list spreadsheet charts"),
  sheets_list_drive_changes: () => labels("Checking Drive changes", "Checked Drive changes", "check Drive changes"),
  sheets_lookup_row: (subject) => labels(subject ? "Looking up row “" + subject + '”' : "Looking up row", subject ? "Looked up row “" + subject + '”' : "Looked up row", "look up row"),
  sheets_move_chart: () => labels("Moving chart", "Moved chart", "move chart"),
  sheets_move_spreadsheet_to_folder: () => labels("Moving spreadsheet", "Moved spreadsheet", "move spreadsheet"),
  sheets_mutate_conditional_format_rules: () => labels("Updating format rules", "Updated format rules", "update format rules"),
  sheets_search_developer_metadata: () => labels("Searching developer metadata", "Searched developer metadata", "search developer metadata"),
  sheets_search_spreadsheets: (subject) => labels(subject ? "Searching Google Sheets “" + subject + '”' : "Searching Google Sheets", subject ? "Searched Google Sheets “" + subject + '”' : "Searched Google Sheets", "search Google Sheets"),
  sheets_set_basic_filter: () => labels("Setting basic filter", "Set basic filter", "set basic filter"),
  sheets_set_data_validation_rule: () => labels("Setting validation rule", "Set validation rule", "set validation rule"),
  sheets_sort_range: () => labels("Sorting range", "Sorted range", "sort range"),
  sheets_copy_sheet_to: () => labels("Copying worksheet tab", "Copied worksheet tab", "copy worksheet tab"),
  sheets_append_values: () => labels("Appending rows", "Appended rows", "append rows"),
  sheets_batch_clear_values: () => labels("Clearing multiple ranges", "Cleared multiple ranges", "clear multiple ranges"),
  sheets_batch_get_by_data_filter: () => labels("Reading filtered ranges", "Read filtered ranges", "read filtered ranges"),
  sheets_update_chart: () => labels("Updating chart", "Updated chart", "update chart"),
  sheets_update_dimension_properties: () => labels("Updating row or column settings", "Updated row or column settings", "update row or column settings"),
  sheets_update_sheet_properties: () => labels("Updating worksheet properties", "Updated worksheet properties", "update worksheet properties"),
  sheets_update_spreadsheet_properties: () => labels("Updating spreadsheet properties", "Updated spreadsheet properties", "update spreadsheet properties"),
  sheets_batch_update_values: () => labels("Updating multiple ranges", "Updated multiple ranges", "update multiple ranges"),
  sheets_upsert_rows: () => labels("Upserting rows", "Upserted rows", "upsert rows"),
  sheets_get_values: () => labels("Reading spreadsheet values", "Read spreadsheet values", "read spreadsheet values"),
  sheets_update_values: () => labels("Updating spreadsheet values", "Updated spreadsheet values", "update spreadsheet values"),
  maps_text_search: (subject) =>
    labels(
      subject ? `Searching Maps for “${subject}”` : 'Searching Google Maps',
      subject ? `Searched Maps for “${subject}”` : 'Searched Google Maps',
      'search Google Maps',
    ),
  maps_nearby_search: (subject) =>
    labels(
      subject ? `Finding nearby ${subject}` : 'Finding nearby places',
      subject ? `Found nearby ${subject}` : 'Found nearby places',
      'find nearby places',
    ),
  maps_get_place_details: () =>
    labels('Checking place details', 'Checked place details', 'check place details'),
  maps_get_route: (subject) =>
    labels(
      subject ? `Checking route ${subject}` : 'Checking directions',
      subject ? `Checked route ${subject}` : 'Checked directions',
      'check directions',
    ),
  maps_compute_route_matrix: () =>
    labels('Comparing travel times', 'Compared travel times', 'compare travel times'),
  maps_geocode_address: (subject) =>
    labels(
      subject ? `Finding coordinates for “${subject}”` : 'Finding coordinates',
      subject ? `Found coordinates for “${subject}”` : 'Found coordinates',
      'find coordinates',
    ),
  maps_geocode_location: () =>
    labels('Looking up address', 'Looked up address', 'look up address'),
  github_find_repositories: (subject) =>
    labels(
      subject ? `Searching GitHub for “${subject}”` : 'Searching GitHub repositories',
      subject ? `Searched GitHub for “${subject}”` : 'Searched GitHub repositories',
      'search GitHub repositories',
    ),
  github_list_repositories: () =>
    labels('Listing GitHub repositories', 'Listed GitHub repositories', 'list GitHub repositories'),
  github_get_repository: (subject) =>
    labels(
      subject ? `Checking repo ${subject}` : 'Checking repository',
      subject ? `Checked repo ${subject}` : 'Checked repository',
      'check repository',
    ),
  github_get_repository_readme: (subject) =>
    labels(
      subject ? `Reading README in ${subject}` : 'Reading repository README',
      subject ? `Read README in ${subject}` : 'Read repository README',
      'read repository README',
    ),
  github_get_repository_content: (subject) =>
    labels(
      subject ? `Reading files in ${subject}` : 'Reading repository files',
      subject ? `Read files in ${subject}` : 'Read repository files',
      'read repository files',
    ),
  github_get_tree: (subject) =>
    labels(
      subject ? `Browsing files in ${subject}` : 'Browsing repository tree',
      subject ? `Browsed files in ${subject}` : 'Browsed repository tree',
      'browse repository tree',
    ),
  github_create_or_update_file: (subject) =>
    labels(
      subject ? `Updating file in ${subject}` : 'Updating repository file',
      subject ? `Updated file in ${subject}` : 'Updated repository file',
      'update repository file',
    ),
  github_list_commits: (subject) =>
    labels(
      subject ? `Checking commits in ${subject}` : 'Checking commits',
      subject ? `Checked commits in ${subject}` : 'Checked commits',
      'check commits',
    ),
  github_get_commit: (subject) =>
    labels(
      subject ? `Reading commit in ${subject}` : 'Reading commit details',
      subject ? `Read commit in ${subject}` : 'Read commit details',
      'read commit details',
    ),
  github_create_issue: (subject) =>
    labels(
      subject ? `Creating issue “${subject}”` : 'Creating GitHub issue',
      subject ? `Created issue “${subject}”` : 'Created GitHub issue',
      'create GitHub issue',
    ),
  github_get_issue: (subject) =>
    labels(
      subject ? `Reading issue in ${subject}` : 'Reading GitHub issue',
      subject ? `Read issue in ${subject}` : 'Reading GitHub issue',
      'read GitHub issue',
    ),
  github_update_issue: (subject) =>
    labels(
      subject ? `Updating issue “${subject}”` : 'Updating GitHub issue',
      subject ? `Updated issue “${subject}”` : 'Updated GitHub issue',
      'update GitHub issue',
    ),
  github_create_issue_comment: (subject) =>
    labels(
      subject ? `Commenting on issue in ${subject}` : 'Commenting on GitHub issue',
      subject ? `Commented on issue in ${subject}` : 'Commented on GitHub issue',
      'comment on GitHub issue',
    ),
  github_list_pull_requests: (subject) =>
    labels(
      subject ? `Listing PRs in ${subject}` : 'Listing pull requests',
      subject ? `Listed PRs in ${subject}` : 'Listed pull requests',
      'list pull requests',
    ),
  github_get_pull_request: (subject) =>
    labels(
      subject ? `Reading PR in ${subject}` : 'Reading pull request',
      subject ? `Read PR in ${subject}` : 'Read pull request',
      'read pull request',
    ),
  github_create_pull_request: (subject) =>
    labels(
      subject ? `Creating PR “${subject}”` : 'Creating pull request',
      subject ? `Created PR “${subject}”` : 'Created pull request',
      'create pull request',
    ),
  github_create_pull_request_review: (subject) =>
    labels(
      subject ? `Reviewing PR in ${subject}` : 'Reviewing pull request',
      subject ? `Reviewed PR in ${subject}` : 'Reviewed pull request',
      'review pull request',
    ),
  github_merge_pull_request: (subject) =>
    labels(
      subject ? `Merging PR in ${subject}` : 'Merging pull request',
      subject ? `Merged PR in ${subject}` : 'Merged pull request',
      'merge pull request',
    ),
  github_dispatch_workflow: (subject) =>
    labels(
      subject ? `Triggering workflow in ${subject}` : 'Triggering workflow',
      subject ? `Triggered workflow in ${subject}` : 'Triggered workflow',
      'trigger workflow',
    ),
  github_list_workflow_runs: (subject) =>
    labels(
      subject ? `Listing workflow runs in ${subject}` : 'Listing workflow runs',
      subject ? `Listed workflow runs in ${subject}` : 'Listed workflow runs',
      'list workflow runs',
    ),
  github_list_workflow_runs_for_workflow: (subject) =>
    labels(
      subject ? `Listing workflow runs in ${subject}` : 'Listing workflow runs',
      subject ? `Listed workflow runs in ${subject}` : 'Listed workflow runs',
      'list workflow runs',
    ),
  github_get_workflow_run: (subject) =>
    labels(
      subject ? `Checking workflow run in ${subject}` : 'Checking workflow run',
      subject ? `Checked workflow run in ${subject}` : 'Checked workflow run',
      'check workflow run',
    ),
  github_get_workflow_run_job: (subject) =>
    labels(
      subject ? `Checking workflow job in ${subject}` : 'Checking workflow job',
      subject ? `Checked workflow job in ${subject}` : 'Checked workflow job',
      'check workflow job',
    ),
  github_download_job_logs: (subject) =>
    labels(
      subject ? `Reading job logs in ${subject}` : 'Reading workflow job logs',
      subject ? `Read job logs in ${subject}` : 'Read workflow job logs',
      'read workflow job logs',
    ),
  github_cancel_workflow_run: (subject) =>
    labels(
      subject ? `Cancelling workflow run in ${subject}` : 'Cancelling workflow run',
      subject ? `Cancelled workflow run in ${subject}` : 'Cancelled workflow run',
      'cancel workflow run',
    ),
  github_rerun_workflow: (subject) =>
    labels(
      subject ? `Rerunning workflow in ${subject}` : 'Rerunning workflow',
      subject ? `Reran workflow in ${subject}` : 'Reran workflow',
      'rerun workflow',
    ),
  github_rerun_failed_jobs: (subject) =>
    labels(
      subject ? `Rerunning failed jobs in ${subject}` : 'Rerunning failed jobs',
      subject ? `Reran failed jobs in ${subject}` : 'Reran failed jobs',
      'rerun failed jobs',
    ),
  github_rerun_job: (subject) =>
    labels(
      subject ? `Rerunning job in ${subject}` : 'Rerunning workflow job',
      subject ? `Reran job in ${subject}` : 'Reran workflow job',
      'rerun workflow job',
    ),
  github_list_workflow_run_artifacts: (subject) =>
    labels(
      subject ? `Listing artifacts in ${subject}` : 'Listing workflow artifacts',
      subject ? `Listed artifacts in ${subject}` : 'Listed workflow artifacts',
      'list workflow artifacts',
    ),
  github_download_artifact: (subject) =>
    labels(
      subject ? `Downloading artifact in ${subject}` : 'Downloading workflow artifact',
      subject ? `Downloaded artifact in ${subject}` : 'Downloaded workflow artifact',
      'download workflow artifact',
    ),
  linkedin_who_am_i: () =>
    labels('Checking LinkedIn account', 'Checked LinkedIn account', 'check LinkedIn account'),
  linkedin_get_my_info: () =>
    labels('Reading your LinkedIn profile', 'Read your LinkedIn profile', 'read your LinkedIn profile'),
  linkedin_get_person: (subject) =>
    labels(
      subject ? `Reading LinkedIn profile ${subject}` : 'Reading LinkedIn profile',
      subject ? `Read LinkedIn profile ${subject}` : 'Read LinkedIn profile',
      'read LinkedIn profile',
    ),
  linkedin_get_company_info: () =>
    labels('Checking LinkedIn company info', 'Checked LinkedIn company info', 'check LinkedIn company info'),
  linkedin_create_post: (subject) =>
    labels(
      subject ? `Publishing LinkedIn post “${subject}”` : 'Publishing LinkedIn post',
      subject ? `Published LinkedIn post “${subject}”` : 'Published LinkedIn post',
      'publish LinkedIn post',
    ),
  linkedin_create_article_share: (subject) =>
    labels(
      subject ? `Sharing “${subject}” on LinkedIn` : 'Sharing link on LinkedIn',
      subject ? `Shared “${subject}” on LinkedIn` : 'Shared link on LinkedIn',
      'share link on LinkedIn',
    ),
  linkedin_create_video_post: (subject) =>
    labels(
      subject ? `Publishing LinkedIn video “${subject}”` : 'Publishing LinkedIn video',
      subject ? `Published LinkedIn video “${subject}”` : 'Published LinkedIn video',
      'publish LinkedIn video',
    ),
  linkedin_upload_image: (subject) =>
    labels(
      subject ? `Uploading image ${subject} to LinkedIn` : 'Uploading image to LinkedIn',
      subject ? `Uploaded image ${subject} to LinkedIn` : 'Uploaded image to LinkedIn',
      'upload image to LinkedIn',
    ),
  linkedin_upload_video: (subject) =>
    labels(
      subject ? `Uploading video ${subject} to LinkedIn` : 'Uploading video to LinkedIn',
      subject ? `Uploaded video ${subject} to LinkedIn` : 'Uploaded video to LinkedIn',
      'upload video to LinkedIn',
    ),
  linkedin_upload_document: (subject) =>
    labels(
      subject ? `Uploading document ${subject} to LinkedIn` : 'Uploading document to LinkedIn',
      subject ? `Uploaded document ${subject} to LinkedIn` : 'Uploaded document to LinkedIn',
      'upload document to LinkedIn',
    ),
  linkedin_create_comment: () =>
    labels('Commenting on LinkedIn post', 'Commented on LinkedIn post', 'comment on LinkedIn post'),
  linkedin_delete_comment: () =>
    labels('Deleting LinkedIn comment', 'Deleted LinkedIn comment', 'delete LinkedIn comment'),
  linkedin_delete_post: () =>
    labels('Deleting LinkedIn post', 'Deleted LinkedIn post', 'delete LinkedIn post'),
  linkedin_get_post_content: () =>
    labels('Reading LinkedIn post', 'Read LinkedIn post', 'read LinkedIn post'),
  linkedin_list_reactions: () =>
    labels('Checking LinkedIn reactions', 'Checked LinkedIn reactions', 'check LinkedIn reactions'),
  linkedin_get_share_stats: (subject) =>
    labels(
      subject ? `Checking share stats for ${subject}` : 'Checking LinkedIn share stats',
      subject ? `Checked share stats for ${subject}` : 'Checked LinkedIn share stats',
      'check LinkedIn share stats',
    ),
  linkedin_get_network_size: (subject) =>
    labels(
      subject ? `Checking follower count for ${subject}` : 'Checking LinkedIn follower count',
      subject ? `Checked follower count for ${subject}` : 'Checked LinkedIn follower count',
      'check LinkedIn follower count',
    ),
  linkedin_get_org_page_stats: (subject) =>
    labels(
      subject ? `Checking page stats for ${subject}` : 'Checking LinkedIn page stats',
      subject ? `Checked page stats for ${subject}` : 'Checked LinkedIn page stats',
      'check LinkedIn page stats',
    ),
};
const MAIL_CHANGES: Record<string, StepLabels> = {
  archive: labels('Archiving mail', 'Archived mail', 'archive mail'),
  trash: labels('Moving mail to the trash', 'Moved mail to the trash', 'move mail to the trash'),
  mark_spam: labels('Marking mail as spam', 'Marked mail as spam', 'mark mail as spam'),
};
const OTHER_TOOL: StepLabels = {
  running: 'Using a tool',
  done: 'Used a tool',
  failed: 'A tool did not work',
  waiting: WAITING,
  declined: 'A tool was not used',
};

function labels(running: string, done: string, failed: string): StepLabels {
  return { running, done, failed: `Could not ${failed}`, waiting: WAITING, declined: `Did not ${failed}` };
}

function toWhom(recipients: string | null): string {
  return recipients ? ` to ${recipients}` : '';
}

function sending(what: string, whatFirst: string, to: string | null): StepLabels {
  return {
    running: `Sending ${what}${toWhom(to)}`,
    done: `Sent ${what}${toWhom(to)}`,
    // Perhaps nobody knows whether it went out.
    failed: `${whatFirst} was not confirmed as sent`,
    waiting: WAITING,
    declined: `${whatFirst}${toWhom(to)} was not sent`,
  };
}

export const THINKING = 'Thinking';
/** The words for it as time goes by, so that nobody wonders whether it is stuck. */
export const STILL_THINKING: { afterMs: number; label: string }[] = [
  { afterMs: 900, label: THINKING },
  { afterMs: 10_000, label: 'Still thinking' },
  { afterMs: 25_000, label: 'This one needs a little longer' },
];
const WRITING: Record<Bubble['kind'], string> = {
  words: 'Typing…',
  table: 'Making a table…',
  code: 'Writing the code…',
};

export function toAgentStep({ id, tool, status, subject }: ToolStep): AgentStep {
  return { id, status, label: (TOOL_LABELS[tool]?.(subject) ?? OTHER_TOOL)[status] };
}

/** What came of something that the user was asked about, and what they said. */
export function approvalLabelsOf({ tool, subject, status, outcome, isAlways, scope }: Approval): {
  what: string;
  /** Null when there was none, because the user went on with something else. */
  answer: string | null;
} {
  const words = TOOL_LABELS[tool]?.(subject) ?? OTHER_TOOL;
  if (status === 'approved') {
    // What goes on right now stands below it, where Dolphin always says it.
    const what = outcome === 'done' || outcome === 'failed' ? words[outcome] : (scope ?? words.running);
    return { what, answer: isAlways ? 'Always approved' : 'Approved' };
  }
  const answers = { pending: WAITING, declined: 'Declined', expired: 'Expired', cancelled: null };
  return { what: words.declined, answer: answers[status] };
}

/** What Dolphin is doing right now. `writing` is what it says next, if that has begun. */
export function activityOf(
  { status, steps, isRetrying }: Pick<AssistantMessage, 'status' | 'steps' | 'isRetrying'>,
  writing: Bubble['kind'] | null,
  isConnectionLost: boolean,
): string {
  if (status === 'waiting') return WAITING;
  if (status === 'working' && isConnectionLost) return 'Connection lost. Reconnecting';
  if (status === 'working' && isRetrying) return 'Taking longer than usual. Trying again';
  // What it said before the tool still has to land.
  if (writing) return WRITING[writing];

  const running = steps.findLast((step) => step.status === 'running');
  return running ? toAgentStep(running).label : THINKING;
}

/** All the longer work that goes on, in one line. Null when there is none. */
export function workLabelOf(work: Work[]): string | null {
  if (work.length <= 1) return work[0]?.title ?? null;
  return `Working on ${work.length} things`;
}

/** Names the time a message was written, with the day the way people say it. */
export function timeLabel(date: Date, today: Date): string {
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${dayLabel(date, today)} ${time}`;
}

function dayLabel(date: Date, today: Date): string {
  const daysAgo = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() !== today.getFullYear() && { year: 'numeric' }),
  });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
