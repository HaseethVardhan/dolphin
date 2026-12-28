import type { Bubble } from '@/lib/chat/bubbles';
import type { AgentStep, Approval, AssistantMessage, ToolStep, Work } from '@/lib/chat/types';

type StepLabels = Record<ToolStep['status'], string>;

const WAITING = 'Waiting for your approval';

type Verb = [running: string, done: string, failed: string];

const ADD: Verb = ['Adding', 'Added', 'add'];
const CHANGE: Verb = ['Changing', 'Changed', 'change'];
const CHECK: Verb = ['Checking', 'Checked', 'check'];
const COPY: Verb = ['Copying', 'Copied', 'copy'];
const CREATE: Verb = ['Creating', 'Created', 'create'];
const DELETE: Verb = ['Deleting', 'Deleted', 'delete'];
const EMPTY: Verb = ['Emptying', 'Emptied', 'empty'];
const FIND: Verb = ['Finding', 'Found', 'find'];
const FIT: Verb = ['Fitting', 'Fitted', 'fit'];
const MERGE: Verb = ['Merging', 'Merged', 'merge'];
const MOVE: Verb = ['Moving', 'Moved', 'move'];
const OPEN: Verb = ['Opening', 'Opened', 'open'];
const PUBLISH: Verb = ['Publishing', 'Published', 'publish'];
const READ: Verb = ['Reading', 'Read', 'read'];
const REMOVE: Verb = ['Removing', 'Removed', 'remove'];
const REPLACE: Verb = ['Replacing', 'Replaced', 'replace'];
const REVIEW: Verb = ['Reviewing', 'Reviewed', 'review'];
const SEARCH: Verb = ['Searching', 'Searched', 'search'];
const SHARE: Verb = ['Sharing', 'Shared', 'share'];
const START: Verb = ['Starting', 'Started', 'start'];
const UPLOAD: Verb = ['Uploading', 'Uploaded', 'upload'];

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
    const what = query ? `your calendar for “${query}”` : 'your calendar';
    return labels(`Checking ${what}`, `Checked ${what}`, `check ${what}`);
  },
  list_all_calendar_events: (query) => {
    const what = query ? `your calendars for “${query}”` : 'all your calendars';
    return labels(`Checking ${what}`, `Checked ${what}`, `check ${what}`);
  },
  find_events: (query) => {
    const what = query ? `your calendar for “${query}”` : 'your calendar';
    return labels(`Searching ${what}`, `Searched ${what}`, `search ${what}`);
  },
  get_event: () => labels('Reading an event', 'Read an event', 'read the event'),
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
  delete_event: () => labels('Deleting the event', 'Deleted the event', 'delete the event'),
  list_event_instances: () =>
    labels('Checking when it comes again', 'Checked when it comes again', 'check when it comes again'),
  move_event: () => labels('Moving the event', 'Moved the event', 'move the event'),
  remove_event_attendee: () => labels('Removing a guest', 'Removed a guest', 'remove the guest'),
  check_availability: () => labels('Checking who is free', 'Checked who is free', 'check who is free'),
  find_free_slots: () => labels('Finding a free time', 'Found a free time', 'find a free time'),
  list_calendars: () => labels('Checking your calendars', 'Checked your calendars', 'check your calendars'),
  get_calendar: () => labels('Checking a calendar', 'Checked a calendar', 'check the calendar'),
  create_calendar: (title) => {
    const what = title ? `calendar “${title}”` : 'a calendar';
    return labels(`Creating ${what}`, `Created ${what}`, `create ${what}`);
  },
  update_calendar: (title) => {
    const what = title ? `calendar “${title}”` : 'the calendar';
    return labels(`Updating ${what}`, `Updated ${what}`, `update ${what}`);
  },
  delete_calendar: () => labels('Deleting the calendar', 'Deleted the calendar', 'delete the calendar'),
  update_reminder: (change) =>
    REMINDER_CHANGES[change ?? ''] ?? labels('Changing a reminder', 'Changed a reminder', 'change the reminder'),
  drive_find_file: on(SEARCH, 'your files in Drive', (name) => `Drive for “${name}”`),
  drive_find_folder: on(SEARCH, 'your folders in Drive', (name) => `Drive for the folder “${name}”`),
  drive_get_file_metadata: on(CHECK, 'the details of a file'),
  drive_download_file: on(OPEN, 'a file from Drive'),
  drive_export_workspace_file: on(OPEN, 'a file from Drive'),
  drive_create_file: on(CREATE, 'a file in Drive', quoted),
  drive_create_file_from_text: on(CREATE, 'a file in Drive', quoted),
  drive_create_folder: on(CREATE, 'a folder in Drive', (name) => `the folder “${name}”`),
  drive_upload_file: on(UPLOAD, 'a file to Drive'),
  drive_copy_file_advanced: on(COPY, 'the file', (name) => `the file as “${name}”`),
  drive_create_shortcut: on(ADD, 'a shortcut in Drive', (name) => `the shortcut “${name}”`),
  drive_move_file: on(MOVE, 'the file'),
  drive_update_file_metadata: on(CHANGE, 'the file', quoted),
  drive_trash_file: on(MOVE, 'the file to the trash'),
  drive_untrash_file: () => labels('Taking the file out of the trash', 'Took the file out of the trash', 'take the file out of the trash'),
  drive_list_permissions: on(CHECK, 'who can see the file'),
  drive_create_permission: () => labels('Sharing the file', 'Shared the file', 'share the file'),
  drive_update_permission: on(CHANGE, 'who can use the file'),
  drive_delete_permission: () => labels('Ending the sharing of the file', 'Ended the sharing of the file', 'end the sharing of the file'),
  docs_copy_document: on(COPY, 'the document', (name) => `the document as “${name}”`),
  docs_create_and_populate_table: on(ADD, 'a table to the document'),
  docs_create_document: on(CREATE, 'a document', quoted),
  docs_create_document_markdown: on(CREATE, 'a document', quoted),
  docs_create_drive_file: on(CREATE, 'a file in Drive', quoted),
  docs_create_footer: on(ADD, 'a footer'),
  docs_create_footnote: on(ADD, 'a footnote'),
  docs_create_header: on(ADD, 'a header'),
  docs_create_named_range: () => labels('Marking a place in the document', 'Marked a place in the document', 'mark a place in the document'),
  docs_create_paragraph_bullets: on(ADD, 'bullet points'),
  docs_create_tab: on(ADD, 'a tab to the document'),
  docs_delete_content_range: on(DELETE, 'text from the document'),
  docs_delete_footer: on(DELETE, 'the footer'),
  docs_delete_header: on(DELETE, 'the header'),
  docs_delete_named_range: () => labels('Taking a mark off the document', 'Took a mark off the document', 'take the mark off the document'),
  docs_delete_paragraph_bullets: on(REMOVE, 'bullet points'),
  docs_delete_tab: on(DELETE, 'a tab of the document'),
  docs_delete_table_column: on(DELETE, 'a column of the table'),
  docs_delete_table_row: on(DELETE, 'a row of the table'),
  docs_export_document_as_pdf: on(READ, 'the document as a PDF'),
  docs_get_drive_file_metadata: on(CHECK, 'the details of the document'),
  docs_get_spreadsheet_values: on(READ, 'the spreadsheet'),
  docs_get_document_by_id: on(READ, 'the document'),
  docs_get_document_end_index: on(CHECK, 'how long the document is'),
  docs_get_document_plaintext: on(READ, 'the document'),
  docs_insert_image_in_table_cell: on(ADD, 'a picture to the table'),
  docs_insert_inline_image: on(ADD, 'a picture to the document'),
  docs_insert_page_break: on(ADD, 'a page break'),
  docs_insert_table: on(ADD, 'a table to the document'),
  docs_insert_table_column: on(ADD, 'a column to the table'),
  docs_insert_table_row: on(ADD, 'a row to the table'),
  docs_insert_text: on(ADD, 'text to the document'),
  docs_insert_text_in_table_cell: on(ADD, 'text to the table'),
  docs_list_drive_item_permissions: on(CHECK, 'who can see the document'),
  docs_list_spreadsheet_charts: on(CHECK, 'the charts of the spreadsheet'),
  docs_replace_all_text: on(REPLACE, 'text in the document'),
  docs_replace_image: on(REPLACE, 'a picture in the document'),
  docs_search_documents: on(SEARCH, 'your documents', (query) => `your documents for “${query}”`),
  docs_unmerge_table_cells: () => labels('Splitting cells of the table', 'Split cells of the table', 'split cells of the table'),
  docs_update_document_markdown: () => labels('Writing the document anew', 'Wrote the document anew', 'write the document anew'),
  docs_update_document_section_markdown: () => labels('Writing a part of the document', 'Wrote a part of the document', 'write a part of the document'),
  docs_update_document_style: on(CHANGE, 'how the document looks'),
  docs_update_existing_document: on(CHANGE, 'the document'),
  docs_update_table_row_style: on(CHANGE, 'how the table looks'),
  docs_update_tab_properties: on(CHANGE, 'a tab of the document'),
  docs_upload_drive_file: on(UPLOAD, 'a file to Drive', (name) => `“${name}” to Drive`),
  sheets_add_sheet: on(ADD, 'a sheet', (name) => `the sheet “${name}”`),
  sheets_aggregate_column_data: () => labels('Adding up a column', 'Added up a column', 'add up the column'),
  sheets_append_dimension: on(ADD, 'rows or columns'),
  sheets_auto_resize_dimensions: on(FIT, 'rows or columns to their content'),
  sheets_batch_clear_values_by_data_filter: on(EMPTY, 'cells of the spreadsheet'),
  sheets_batch_get: on(READ, 'the spreadsheet'),
  sheets_batch_get_by_data_filter: on(READ, 'the spreadsheet'),
  sheets_batch_update_values_by_data_filter: on(CHANGE, 'cells of the spreadsheet'),
  sheets_clear_basic_filter: on(REMOVE, 'the filter'),
  sheets_clear_values: on(EMPTY, 'cells of the spreadsheet'),
  sheets_batch_clear_values: on(EMPTY, 'cells of the spreadsheet'),
  sheets_create_chart: on(ADD, 'a chart', (name) => `the chart “${name}”`),
  sheets_create_spreadsheet: on(CREATE, 'a spreadsheet', quoted),
  sheets_create_column: on(ADD, 'a column'),
  sheets_create_row: on(ADD, 'a row'),
  sheets_delete_chart: on(DELETE, 'the chart'),
  sheets_delete_dimension: on(DELETE, 'rows or columns'),
  sheets_delete_sheet: on(DELETE, 'the sheet'),
  sheets_export_drive_file: on(READ, 'the spreadsheet'),
  sheets_export_sheet_as_pdf: on(READ, 'the sheet as a PDF'),
  sheets_find_replace: on(REPLACE, 'text in the spreadsheet'),
  sheets_format_cell: on(CHANGE, 'how cells look'),
  sheets_get_conditional_format_rules: on(CHECK, 'the colour rules of the spreadsheet'),
  sheets_get_data_validation_rules: on(CHECK, 'what may stand in the cells'),
  sheets_get_drive_file_metadata: on(CHECK, 'the details of the spreadsheet'),
  sheets_get_sheet_names: on(CHECK, 'the sheets of the spreadsheet'),
  sheets_get_spreadsheet_by_data_filter: on(READ, 'the spreadsheet'),
  sheets_get_spreadsheet_info: on(CHECK, 'the details of the spreadsheet'),
  sheets_insert_dimension: on(ADD, 'rows or columns'),
  sheets_list_charts: on(CHECK, 'the charts of the spreadsheet'),
  sheets_list_drive_changes: on(CHECK, 'what has changed in Drive'),
  sheets_lookup_row: on(FIND, 'a row', (query) => `the row with “${query}”`),
  sheets_move_chart: on(MOVE, 'the chart'),
  sheets_move_spreadsheet_to_folder: on(MOVE, 'the spreadsheet'),
  sheets_mutate_conditional_format_rules: on(CHANGE, 'the colour rules of the spreadsheet'),
  sheets_search_developer_metadata: () => labels('Looking through the spreadsheet', 'Looked through the spreadsheet', 'look through the spreadsheet'),
  sheets_search_spreadsheets: on(SEARCH, 'your spreadsheets', (query) => `your spreadsheets for “${query}”`),
  sheets_set_basic_filter: on(ADD, 'a filter'),
  sheets_set_data_validation_rule: on(CHANGE, 'what may stand in the cells'),
  sheets_sort_range: () => labels('Sorting the rows', 'Sorted the rows', 'sort the rows'),
  sheets_copy_sheet_to: on(COPY, 'the sheet to another spreadsheet'),
  sheets_append_values: on(ADD, 'rows to the spreadsheet'),
  sheets_update_chart: on(CHANGE, 'the chart'),
  sheets_update_dimension_properties: on(CHANGE, 'rows or columns'),
  sheets_update_sheet_properties: on(CHANGE, 'the sheet'),
  sheets_update_spreadsheet_properties: on(CHANGE, 'the spreadsheet'),
  sheets_batch_update_values: on(CHANGE, 'cells of the spreadsheet'),
  sheets_upsert_rows: () => labels('Updating rows', 'Updated rows', 'update rows'),
  sheets_get_values: on(READ, 'the spreadsheet'),
  sheets_update_values: on(CHANGE, 'cells of the spreadsheet'),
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
  github_find_repositories: on(SEARCH, 'GitHub', (query) => `GitHub for “${query}”`),
  github_list_repositories: on(CHECK, 'your repositories'),
  github_get_repository: on(CHECK, 'a repository', (repo) => repo),
  github_get_repository_readme: on(READ, 'the README', (repo) => `the README of ${repo}`),
  github_get_repository_content: on(READ, 'files', (repo) => `files in ${repo}`),
  github_get_tree: on(READ, 'the list of files', (repo) => `the list of files in ${repo}`),
  github_create_or_update_file: on(CHANGE, 'a file', (repo) => `a file in ${repo}`),
  github_list_commits: on(CHECK, 'the commits', (repo) => `the commits in ${repo}`),
  github_get_commit: on(READ, 'a commit', (repo) => `a commit in ${repo}`),
  github_create_issue: on(CREATE, 'a GitHub issue', (title) => `the issue “${title}”`),
  github_get_issue: on(READ, 'a GitHub issue', (repo) => `an issue in ${repo}`),
  github_update_issue: on(CHANGE, 'the GitHub issue'),
  github_create_issue_comment: () => labels('Commenting on the issue', 'Commented on the issue', 'comment on the issue'),
  github_list_pull_requests: on(CHECK, 'the pull requests', (repo) => `the pull requests in ${repo}`),
  github_get_pull_request: on(READ, 'a pull request', (repo) => `a pull request in ${repo}`),
  github_create_pull_request: on(CREATE, 'a pull request', (title) => `the pull request “${title}”`),
  github_create_pull_request_review: on(REVIEW, 'the pull request', (repo) => `the pull request in ${repo}`),
  github_merge_pull_request: on(MERGE, 'the pull request', (repo) => `the pull request in ${repo}`),
  github_dispatch_workflow: on(START, 'a workflow', (repo) => `a workflow in ${repo}`),
  github_list_workflow_runs: on(CHECK, 'the workflow runs', (repo) => `the workflow runs in ${repo}`),
  github_list_workflow_runs_for_workflow: on(CHECK, 'the workflow runs', (repo) => `the workflow runs in ${repo}`),
  github_get_workflow_run: on(CHECK, 'a workflow run', (repo) => `a workflow run in ${repo}`),
  github_get_workflow_run_job: on(CHECK, 'a job', (repo) => `a job in ${repo}`),
  github_download_job_logs: on(READ, 'the log of a job', (repo) => `the log of a job in ${repo}`),
  github_cancel_workflow_run: () => labels('Stopping the workflow', 'Stopped the workflow', 'stop the workflow'),
  github_rerun_workflow: () => labels('Running the workflow again', 'Ran the workflow again', 'run the workflow again'),
  github_rerun_failed_jobs: () => labels('Running the failed jobs again', 'Ran the failed jobs again', 'run the failed jobs again'),
  github_rerun_job: () => labels('Running the job again', 'Ran the job again', 'run the job again'),
  github_list_workflow_run_artifacts: on(CHECK, 'the files of a run', (repo) => `the files of a run in ${repo}`),
  github_download_artifact: on(OPEN, 'a file of a run', (repo) => `a file of a run in ${repo}`),
  linkedin_who_am_i: on(CHECK, 'your LinkedIn account'),
  linkedin_get_my_info: on(READ, 'your LinkedIn profile'),
  linkedin_get_person: on(READ, 'a LinkedIn profile'),
  linkedin_get_company_info: on(CHECK, 'your LinkedIn pages'),
  linkedin_create_post: on(PUBLISH, 'the LinkedIn post', (text) => `the LinkedIn post “${text}”`),
  linkedin_create_article_share: on(SHARE, 'a link on LinkedIn', (title) => `“${title}” on LinkedIn`),
  linkedin_create_video_post: on(PUBLISH, 'the LinkedIn video', (text) => `the LinkedIn video “${text}”`),
  linkedin_upload_image: on(UPLOAD, 'a picture to LinkedIn'),
  linkedin_upload_video: on(UPLOAD, 'a video to LinkedIn'),
  linkedin_upload_document: on(UPLOAD, 'a document to LinkedIn'),
  linkedin_create_comment: () => labels('Commenting on the LinkedIn post', 'Commented on the LinkedIn post', 'comment on the LinkedIn post'),
  linkedin_delete_comment: on(DELETE, 'the LinkedIn comment'),
  linkedin_delete_post: on(DELETE, 'the LinkedIn post'),
  linkedin_get_post_content: on(READ, 'a LinkedIn post'),
  linkedin_list_reactions: on(CHECK, 'the reactions on LinkedIn'),
  linkedin_get_share_stats: on(CHECK, 'how the posts do on LinkedIn'),
  linkedin_get_network_size: on(CHECK, 'the followers on LinkedIn'),
  linkedin_get_org_page_stats: on(CHECK, 'who visits the LinkedIn page'),
};
const MAIL_CHANGES: Record<string, StepLabels> = {
  archive: labels('Archiving mail', 'Archived mail', 'archive mail'),
  trash: labels('Moving mail to the trash', 'Moved mail to the trash', 'move mail to the trash'),
  mark_spam: labels('Marking mail as spam', 'Marked mail as spam', 'mark mail as spam'),
};
/** The server sends what it did in these words. */
const REMINDER_CHANGES: Record<string, StepLabels> = {
  'marking done': labels('Marking a reminder as done', 'Marked a reminder as done', 'mark the reminder as done'),
  cancelling: labels('Cancelling a reminder', 'Cancelled a reminder', 'cancel the reminder'),
  moving: labels('Moving a reminder', 'Moved a reminder', 'move the reminder'),
  approving: labels('Approving a task', 'Approved a task', 'approve the task'),
  skipping: labels('Skipping it this time', 'Skipped it this time', 'skip it this time'),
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

/** Such as "Creating a document", or "Creating “Plan”" when it has a name. */
function on([running, done, failed]: Verb, what: string, named?: (subject: string) => string) {
  return (subject: string | null): StepLabels => {
    const it = subject && named ? named(subject) : what;
    return labels(`${running} ${it}`, `${done} ${it}`, `${failed} ${it}`);
  };
}

function quoted(name: string): string {
  return `“${name}”`;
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
  words: 'Typing',
  table: 'Making a table',
  code: 'Writing the code',
};

export function toAgentStep({ id, tool, status, subject }: ToolStep): AgentStep {
  return { id, status, label: (TOOL_LABELS[tool]?.(subject) ?? OTHER_TOOL)[status] };
}

/** What came of something that the user was asked about, and what they said. */
export function approvalLabelsOf({ tool, subject, app, status, outcome, remark, isAlways, scope }: Approval): {
  what: string;
  /** Null when there was none, because the user went on with something else. */
  answer: string | null;
} {
  const words = TOOL_LABELS[tool]?.(subject) ?? OTHER_TOOL;
  if (status === 'approved') {
    // What goes on right now stands below it, where Dolphin always says it.
    const what =
      remark === 'unknown'
        ? `Not confirmed. Look in ${app.name}`
        : remark === 'partly'
          ? `Only partly done. Look in ${app.name}`
          : outcome === 'done' || outcome === 'failed'
            ? words[outcome]
            : (scope ?? words.running);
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
