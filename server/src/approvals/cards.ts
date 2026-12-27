import rrule from "rrule";

import type { Plugins, ToolCall } from "../agent-core/index.ts";
import type { MailPreview } from "../agent-core/tools/mail-access.ts";
import type { Card } from "./approval.ts";
import type { Action } from "./policy.ts";

/** The user waits for the card, and it can do without a name. */
const LOOK_UP_MS = 8_000;
const LONGEST_VALUE = 300;
const LONGEST_TEXT = 20_000;
const MOST_NAMED = 5;
const MOST_ROWS = 30;

type Input = Record<string, unknown>;
/** What only the app knows, such as the name of a file that the model has the id of. */
type Facts = Input | null;

export interface CardContext {
  plugins: Plugins;
  timeZone?: string;
  /** For a call that sends one. */
  mail: MailPreview | null;
}

/** The question that each tool asks. */
const QUESTIONS: Record<string, string> = {
  send_mail: "Send this mail?",
  reply_mail: "Send this reply?",
  forward_mail: "Forward this mail?",
  send_draft: "Send this draft?",
  draft_mail: "Save this draft?",
  organize_mail: "Change this mail?",
  create_event: "Add this event?",
  quick_add_event: "Add this event?",
  update_event: "Change this event?",
  patch_event: "Change this event?",
  move_event: "Move this event?",
  remove_event_attendee: "Remove this guest?",
  delete_event: "Delete this event?",
  create_calendar: "Create this calendar?",
  update_calendar: "Change this calendar?",
  delete_calendar: "Delete this calendar for good?",
  drive_create_file: "Create this file?",
  drive_create_file_from_text: "Create this file?",
  drive_create_folder: "Create this folder?",
  drive_upload_file: "Upload this file?",
  drive_copy_file_advanced: "Copy this file?",
  drive_create_shortcut: "Add this shortcut?",
  drive_move_file: "Move this file?",
  drive_update_file_metadata: "Change this file?",
  drive_untrash_file: "Restore this file?",
  drive_create_permission: "Share this file?",
  drive_update_permission: "Change who can use this file?",
  drive_delete_permission: "Stop sharing this file?",
  drive_trash_file: "Move this file to the trash?",
  docs_copy_document: "Copy this document?",
  docs_create_document: "Create this document?",
  docs_create_document_markdown: "Create this document?",
  docs_create_drive_file: "Create this file?",
  docs_upload_drive_file: "Upload this file?",
  sheets_create_spreadsheet: "Create this spreadsheet?",
  github_create_issue: "Open this issue?",
  github_update_issue: "Change this issue?",
  github_create_issue_comment: "Post this comment?",
  github_create_or_update_file: "Commit this file?",
  github_create_pull_request: "Open this pull request?",
  github_create_pull_request_review: "Submit this review?",
  github_merge_pull_request: "Merge this pull request?",
  github_dispatch_workflow: "Run this workflow?",
  github_cancel_workflow_run: "Cancel this run?",
  github_rerun_workflow: "Run this again?",
  github_rerun_failed_jobs: "Run the failed jobs again?",
  github_rerun_job: "Run this job again?",
  linkedin_create_post: "Publish this post?",
  linkedin_create_article_share: "Publish this post?",
  linkedin_create_video_post: "Publish this video?",
  linkedin_create_comment: "Publish this comment?",
  linkedin_delete_comment: "Delete this comment?",
  linkedin_delete_post: "Delete this post?",
};
/** For the many small tools of these two, which are all about one file. */
const QUESTIONS_BY_ACTION: Record<string, string> = {
  "google_docs.edit": "Edit this document?",
  "google_sheets.edit": "Edit this spreadsheet?",
  "google_sheets.delete": "Delete data from this spreadsheet?",
};

const MAIL_QUESTIONS: Record<string, [one: string, more: string]> = {
  archive: ["Archive this mail?", "Archive these mails?"],
  move_to_inbox: ["Move this mail to the inbox?", "Move these mails to the inbox?"],
  mark_read: ["Mark this mail as read?", "Mark these mails as read?"],
  mark_unread: ["Mark this mail as unread?", "Mark these mails as unread?"],
  star: ["Star this mail?", "Star these mails?"],
  unstar: ["Take the star off this mail?", "Take the stars off these mails?"],
  add_label: ["Label this mail?", "Label these mails?"],
  remove_label: ["Take the label off this mail?", "Take the label off these mails?"],
  mark_spam: ["Mark this mail as spam?", "Mark these mails as spam?"],
  not_spam: ["Take this mail out of spam?", "Take these mails out of spam?"],
  trash: ["Move this mail to the trash?", "Move these mails to the trash?"],
  restore: ["Restore this mail?", "Restore these mails?"],
};

export function questionOf({ tool, input }: Pick<ToolCall, "tool" | "input">, { app, id }: Action): string {
  const values = asInput(input);
  if (tool === "organize_mail") {
    const [one, more] = MAIL_QUESTIONS[textOf(values.change) ?? ""] ?? ["Change this mail?", "Change these mails?"];
    return listOf(values.threadIds).length > 1 ? more : one;
  }
  if (tool === "patch_event" && values.status === "cancelled") return "Cancel this event?";
  if (tool === "patch_event" && textOf(values.rsvpResponse)) return "Answer this invitation?";
  return QUESTIONS[tool] ?? QUESTIONS_BY_ACTION[`${app}.${id}`] ?? "May Dolphin do this?";
}

/** What Dolphin wants to do, the way the user would say it: names and not ids, and all of what will be written. */
export async function cardOf(call: ToolCall, action: Action, context: CardContext): Promise<Card> {
  const input = asInput(call.input);
  const { details, text = null, warning = null, hint = null } = await describe(call.tool, input, action, context);
  return {
    title: questionOf(call, action),
    details: details.flatMap(({ label, value }) => (value ? [{ label, value: cut(value, LONGEST_VALUE) }] : [])),
    text: text?.trim() ? cut(text.trim(), LONGEST_TEXT) : null,
    hint: warning ?? hint,
    isWarning: warning !== null,
    isRisky: ["delete", "trash", "merge"].includes(action.id),
  };
}

/** The document or spreadsheet that a call changes. */
export function targetOf(input: unknown): string | null {
  const values = asInput(input);
  return textOf(values.document_id) ?? textOf(values.documentId) ?? textOf(values.spreadsheet_id) ?? textOf(values.spreadsheetId) ?? textOf(values.id);
}

interface Description {
  details: { label: string; value: string | null }[];
  text?: string | null;
  hint?: string | null;
  /** In place of the hint. */
  warning?: string | null;
}

async function describe(tool: string, input: Input, action: Action, context: CardContext): Promise<Description> {
  switch (action.app) {
    case "gmail":
      return describeMail(tool, input, context);
    case "google_calendar":
      return describeEvent(tool, input, context);
    case "google_drive":
      return describeFile(tool, input, context);
    case "google_docs":
    case "google_sheets":
      return describeDocument(tool, input, action, context);
    case "github":
      return describeRepository(tool, input, context);
    case "linkedin":
      return describePost(tool, input, context);
    default:
      return { details: [] };
  }
}

async function describeMail(tool: string, input: Input, { plugins, mail }: CardContext): Promise<Description> {
  if (tool === "organize_mail") {
    const threads = [...new Set(listOf(input.threadIds).flatMap((id) => textOf(id) ?? []))];
    const named = await Promise.all(
      threads.slice(0, MOST_NAMED).map((threadId) => lookUp(plugins.mail?.read({ threadId }))),
    );
    const mails = named.map((facts) => {
      const [first] = listOf(facts?.mails).map(asInput);
      return [nameIn(textOf(first?.from)), textOf(first?.subject)].filter(Boolean).join(": ") || "A mail";
    });
    const more = threads.length - mails.length;
    return {
      details: [
        { label: "Label", value: textOf(input.label) },
        { label: threads.length === 1 ? "Mail" : `${threads.length} mails`, value: [...mails, ...(more > 0 ? [`and ${more} more`] : [])].join("\n") },
      ],
      hint: input.change === "trash" ? "Gmail keeps it in the trash for 30 days." : null,
    };
  }
  const to = mail?.to ?? addressesOf(input.to);
  const cc = mail?.cc ?? addressesOf(input.cc);
  return {
    details: [
      { label: "To", value: to.join(", ") },
      { label: "Cc", value: cc.join(", ") },
      { label: "Bcc", value: (mail?.bcc ?? addressesOf(input.bcc)).join(", ") },
      { label: "Subject", value: textOf(input.subject) ?? mail?.subject ?? null },
    ],
    text: mail ? mail.text : textOf(input.body),
    warning: mail && mail.strangers.length > 0 ? `You have not named ${mail.strangers.join(" or ")} here, so check the address.` : null,
  };
}

async function describeEvent(tool: string, input: Input, { plugins, timeZone }: CardContext): Promise<Description> {
  const calendarId = textOf(input.calendarId) ?? undefined;
  if (tool.endsWith("_calendar")) {
    const facts = tool === "create_calendar" ? null : await lookUp(plugins.calendar?.getCalendar({ calendarId }));
    return {
      details: [
        { label: "Calendar", value: find(facts, "summary") ?? textOf(input.summary) },
        { label: "New name", value: facts ? textOf(input.summary) : null },
        { label: "Place", value: textOf(input.location) },
      ],
      text: textOf(input.description),
      warning: tool === "delete_calendar" ? "All events in it are deleted too. This cannot be taken back." : null,
    };
  }
  if (tool === "quick_add_event") return { details: [{ label: "Event", value: textOf(input.text) }] };

  const eventId = textOf(input.eventId);
  const facts = eventId ? await lookUp(plugins.calendar?.getEvent({ eventId, calendarId, timeZone })) : null;
  const known = facts && { start: timeIn(facts.start), end: timeIn(facts.end) };
  const start = textOf(input.startDatetime) ?? textOf(input.startDate) ?? textOf(input.startTime);
  const end = textOf(input.endDatetime) ?? textOf(input.endDate) ?? textOf(input.endTime);
  const guests = listOf(input.attendees).flatMap((guest) => textOf(guest) ?? textOf(asInput(guest).email) ?? []);
  const isDeleting = tool === "delete_event" || input.status === "cancelled";
  const mailsPeople = input.sendUpdates === "all" || input.sendUpdates === "externalOnly";
  const title = find(facts, "summary");
  const newTitle = textOf(input.summary);
  return {
    details: [
      { label: "Event", value: title ?? newTitle ?? (eventId ? "Its name could not be looked up" : null) },
      { label: "New name", value: title && newTitle !== title ? newTitle : null },
      { label: "When", value: start ? null : whenOf(known?.start, known?.end, timeZone) },
      { label: known?.start ? "New time" : "When", value: whenOf(start, end ?? endAfter(start, input), timeZone) },
      { label: "Repeats", value: repeatsOf(input.recurrence) },
      { label: "Place", value: textOf(input.location) },
      { label: "Guests", value: guests.join(", ") },
      { label: "Guest", value: textOf(input.attendeeEmail) },
      { label: "Your answer", value: answerOf(input.rsvpResponse) },
      { label: "To calendar", value: textOf(input.destination) },
      { label: "Meet link", value: input.createMeetingRoom === true ? "Yes" : null },
    ],
    text: textOf(input.description),
    hint: guests.length > 0 || mailsPeople
      ? isDeleting ? "Google tells the guests." : "Google may mail the guests."
      : null,
  };
}

async function describeFile(tool: string, input: Input, { plugins }: CardContext): Promise<Description> {
  const nameOf = async (id: string | null) => {
    if (!id) return null;
    const facts = await lookUp(plugins.drive?.getFileMetadata({ fileId: id, fields: "id,name", supportsAllDrives: true }));
    return find(facts, "name") ?? "Its name could not be looked up";
  };
  const fileId = textOf(input.file_id) ?? textOf(input.fileId) ?? textOf(input.target_id);
  const folderId = textOf(input.parent_id) ?? textOf(input.folder_to_upload_to) ?? textOf(input.add_parents) ?? textOf(input.addParents) ?? textOf(listOf(input.parents)[0]);
  const permissionId = textOf(input.permission_id) ?? textOf(input.permissionId);
  const [file, folder, permissions] = await Promise.all([
    nameOf(fileId),
    nameOf(folderId),
    permissionId && fileId ? lookUp(plugins.drive?.listPermissions({ fileId, fields: "permissions(id,emailAddress,displayName,type,role)" })) : null,
  ]);
  const permission = listOf(permissions?.permissions).map(asInput).find(({ id }) => id === permissionId);
  const role = textOf(input.role) ?? textOf(asInput(input.permission).role);
  const newName = textOf(input.name) ?? textOf(input.file_name) ?? textOf(input.title) ?? textOf(asInput(input.file_to_upload).name);
  const isForAnyone = input.type === "anyone";
  return {
    details: [
      { label: "File", value: file ?? newName },
      { label: "New name", value: file ? newName : null },
      { label: tool === "drive_move_file" ? "To folder" : "In folder", value: folder },
      { label: "With", value: isForAnyone ? "Anyone with the link" : (textOf(input.email_address) ?? textOf(input.domain) ?? find(permission ?? null, "emailAddress") ?? find(permission ?? null, "displayName")) },
      { label: "They can", value: ROLES[role ?? ""] ?? role },
      { label: "Description", value: textOf(input.description) },
    ],
    text: textOf(input.text_content) ?? textOf(input.email_message),
    warning:
      input.transfer_ownership === true || input.transferOwnership === true
        ? "The file will belong to them, and not to you."
        : isForAnyone
          ? "Everyone who gets the link can open it."
          : null,
  };
}

const ROLES: Record<string, string> = {
  reader: "View",
  commenter: "View and comment",
  writer: "Edit",
  fileOrganizer: "Edit and move",
  organizer: "Manage",
  owner: "Own it",
};

async function describeDocument(tool: string, input: Input, action: Action, { plugins }: CardContext): Promise<Description> {
  const isSheet = action.app === "google_sheets";
  const isNew = action.id === "create";
  const id = targetOf(input);
  const access = isSheet ? plugins.sheets : plugins.docs;
  const facts = id ? await lookUp(access?.getDriveFileMetadata({ fileId: id, fields: "id,name", supportsAllDrives: true })) : null;
  const name = id && (find(facts, "name") ?? find(facts, "title") ?? "Its name could not be looked up");
  const newName = textOf(input.title) ?? textOf(input.name) ?? textOf(asInput(input.properties).title);
  return {
    details: [
      { label: isSheet ? "Spreadsheet" : "Document", value: name || newName },
      { label: isNew && name ? "New name" : "Name", value: name ? newName : null },
      ...(isNew
        ? []
        : [
            // The tools are named after what they do, as in `docs_insert_table_row`.
            { label: "Change", value: wordsOf(tool) },
            { label: "Tab", value: textOf(input.sheetName) ?? textOf(input.sheet_name) },
            { label: "Cells", value: textOf(input.range) ?? textOf(input.data_range) ?? listOf(input.ranges).flatMap((range) => textOf(range) ?? []).join(", ") },
            { label: "Find", value: textOf(input.find_text) ?? textOf(input.find) },
            { label: "Replace with", value: textOf(input.replace_text, true) ?? textOf(input.replace, true) },
          ]),
    ],
    text: writtenIn(input),
    warning: tool === "docs_update_document_markdown" ? "This takes the place of everything that is in it now." : null,
    hint:
      action.id === "delete"
        ? null
        : isNew
          ? "Your approval also covers filling it in."
          : "Your approval also covers other edits to it in this reply.",
  };
}

/** What will stand in the document, or in the cells. */
function writtenIn(input: Input): string | null {
  const words = textOf(input.text_to_insert) ?? textOf(input.markdown_text) ?? textOf(input.markdown) ?? textOf(input.text);
  if (words) return words;
  const tables = [input.values, input.rows, input.cellData, ...listOf(input.data).map((part) => asInput(part).values)];
  const rows = tables.flatMap((table) => listOf(table)).map((row) =>
    (Array.isArray(row) ? row : typeof row === "object" && row !== null ? Object.values(row) : [row]).map((cell) => String(cell ?? "")).join("  ·  "),
  );
  if (rows.length === 0) return listOf(input.edit_docs).length > 0 ? cut(JSON.stringify(input.edit_docs, null, 1), LONGEST_TEXT) : null;
  const more = rows.length - MOST_ROWS;
  return [...rows.slice(0, MOST_ROWS), ...(more > 0 ? [`and ${more} more rows`] : [])].join("\n");
}

async function describeRepository(tool: string, input: Input, { plugins }: CardContext): Promise<Description> {
  const { owner, repo } = input;
  const pull = typeof input.pull_number === "number" ? input.pull_number : null;
  const issue = typeof input.issue_number === "number" ? input.issue_number : null;
  const run = typeof input.run_id === "number" ? input.run_id : null;
  const facts =
    pull !== null
      ? await lookUp(plugins.github?.getPullRequest({ owner, repo, pull_number: pull }))
      : issue !== null
        ? await lookUp(plugins.github?.getIssue({ owner, repo, issue_number: issue }))
        : run !== null
          ? await lookUp(plugins.github?.getWorkflowRun({ owner, repo, run_id: run }))
          : null;
  const title = find(facts, "title");
  const newTitle = textOf(input.title);
  const numbered = (number: number) => [`#${number}`, title].filter(Boolean).join(" ");
  const branches = textOf(input.head) && `${textOf(input.head)} into ${textOf(input.base)}`;
  return {
    details: [
      { label: "Repository", value: [owner, repo].flatMap((part) => textOf(part) ?? []).join("/") },
      { label: "Pull request", value: pull === null ? null : numbered(pull) },
      { label: "Issue", value: issue === null ? null : numbered(issue) },
      { label: "Run", value: run === null ? null : (find(facts, "name") ?? String(run)) },
      { label: "Title", value: newTitle },
      { label: "Branches", value: branches || null },
      { label: "File", value: textOf(input.path) },
      { label: "Branch", value: tool === "github_create_or_update_file" ? (textOf(input.branch) ?? "The main one") : textOf(input.ref) },
      { label: "Message", value: textOf(input.message) },
      { label: "Workflow", value: input.workflow_id === undefined ? null : String(input.workflow_id) },
      { label: "With", value: input.inputs === undefined ? null : typeof input.inputs === "string" ? input.inputs : JSON.stringify(input.inputs) },
      { label: "Verdict", value: VERDICTS[textOf(input.event) ?? ""] ?? null },
      { label: "State", value: textOf(input.state) },
      { label: "Labels", value: listOf(input.labels).join(", ") },
      { label: "Assigned to", value: [...listOf(input.assignees), textOf(input.assignee) ?? ""].filter(Boolean).join(", ") },
      { label: "How", value: MERGES[textOf(input.merge_method) ?? ""] ?? null },
    ],
    text: textOf(input.content) ?? textOf(input.body) ?? textOf(input.commit_message),
  };
}

const VERDICTS: Record<string, string> = { APPROVE: "Approve", REQUEST_CHANGES: "Ask for changes", COMMENT: "Only a comment" };
const MERGES: Record<string, string> = { merge: "With a merge commit", squash: "As one commit", rebase: "Rebased" };

async function describePost(tool: string, input: Input, { plugins }: CardContext): Promise<Description> {
  if (tool === "linkedin_delete_post") {
    const facts = await lookUp(plugins.linkedin?.getPostContent({ post_id: textOf(input.share_id) }));
    return { details: [], text: find(facts, "commentary") ?? "Its words could not be looked up.", warning: "This cannot be taken back." };
  }
  const share = asInput(asInput(input.specificContent)["com.linkedin.ugc.ShareContent"]);
  const [media] = listOf(share.media).map(asInput);
  const author = textOf(input.author) ?? textOf(input.actor);
  const visibility = textOf(input.visibility) ?? textOf(Object.values(asInput(input.visibility))[0]);
  return {
    details: [
      { label: "As", value: author?.startsWith("urn:li:organization") ? "Your company page" : null },
      { label: "Seen by", value: tool.includes("comment") ? null : (AUDIENCES[visibility ?? "PUBLIC"] ?? visibility) },
      { label: "Link", value: textOf(media?.originalUrl) },
      { label: "Title", value: textOf(input.title) ?? textOf(asInput(media?.title).text) },
      { label: "Pictures", value: listOf(input.images).flatMap((image) => textOf(asInput(image).name) ?? []).join(", ") },
    ],
    text: textOf(input.commentary) ?? textOf(asInput(share.shareCommentary).text) ?? textOf(asInput(input.message).text),
    warning: tool === "linkedin_delete_comment" ? "This cannot be taken back." : null,
  };
}

const AUDIENCES: Record<string, string> = {
  PUBLIC: "Anyone",
  CONNECTIONS: "Your connections",
  LOGGED_IN: "Everyone on LinkedIn",
  CONTAINER: "The group",
};

/** Null when it takes too long or goes wrong: then the card does without it. */
async function lookUp(work: Promise<unknown> | undefined): Promise<Facts> {
  if (!work) return null;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), LOOK_UP_MS);
  });
  try {
    const found = await Promise.race([work, late]);
    return typeof found === "object" && found !== null && !Array.isArray(found) ? (found as Input) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Composio wraps what the app says now and then, so it is looked for a little deeper too. */
function find(facts: Facts, key: string, depth = 2): string | null {
  if (!facts) return null;
  const here = textOf(facts[key]);
  if (here || depth === 0) return here;
  for (const value of Object.values(facts)) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const inside = find(value as Input, key, depth - 1);
    if (inside) return inside;
  }
  return null;
}

function asInput(value: unknown): Input {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Input) : {};
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function textOf(value: unknown, isEmptyFine = false): string | null {
  if (typeof value !== "string") return null;
  if (value.trim()) return value;
  return isEmptyFine ? "Nothing" : null;
}

function addressesOf(value: unknown): string[] {
  return listOf(value).flatMap((address) => textOf(address) ?? []);
}

/** `Ravi Kumar <ravi@example.com>` is Ravi Kumar to the user. */
function nameIn(header: string | null): string | null {
  return header?.replace(/\s*<[^<>]*>\s*$/, "").replace(/^"|"$/g, "") || header;
}

function wordsOf(tool: string): string {
  const words = tool.replace(/^[a-z]+_/, "").replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function cut(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

function answerOf(value: unknown): string | null {
  const answers: Record<string, string> = { accepted: "Yes", declined: "No", tentative: "Maybe", needsAction: "Not yet" };
  return typeof value === "string" ? (answers[value] ?? null) : null;
}

function timeIn(value: unknown): string | null {
  const time = asInput(value);
  return textOf(time.dateTime) ?? textOf(time.date) ?? textOf(value);
}

function repeatsOf(value: unknown): string | null {
  const rule = listOf(value).find((line): line is string => typeof line === "string" && line.startsWith("RRULE"));
  if (!rule) return null;
  try {
    const words = rrule.rrulestr(rule).toText();
    return words.charAt(0).toUpperCase() + words.slice(1);
  } catch {
    return rule;
  }
}

/** When the call gives a length instead of an end. */
function endAfter(start: string | null, { eventDurationHour, eventDurationMinutes }: Input): string | null {
  const minutes = Number(eventDurationHour ?? 0) * 60 + Number(eventDurationMinutes ?? 0);
  const from = start && /T\d\d:\d\d/.test(start) && minutes > 0 ? clockOf(start) : null;
  return from ? new Date(from.getTime() + minutes * 60_000).toISOString().slice(0, 19) : null;
}

/** The time on the clock, whatever zone it is in: as if it were UTC. */
function clockOf(time: string, timeZone?: string): Date | null {
  const isExact = /Z$/i.test(time) && /T/.test(time);
  const local = isExact
    ? new Date(time).toLocaleString("sv-SE", { timeZone: timeZone ?? "Asia/Kolkata" }).replace(" ", "T")
    : time.replace(/(?<=T.*)(?:Z|[+-]\d\d:?\d\d)$/i, "");
  const date = new Date(`${local.length === 10 ? `${local}T00:00:00` : local}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** As people say it: `Sat, 2 Jan 2027, 1:00 pm to 2:00 pm`. */
export function whenOf(start?: string | null, end?: string | null, timeZone?: string): string | null {
  const from = start ? clockOf(start, timeZone) : null;
  if (!start || !from) return start ?? null;
  const day = (date: Date) => {
    const weekday = date.toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "short" });
    return `${weekday}, ${date.toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })}`;
  };
  const hour = (date: Date) => date.toLocaleTimeString("en-IN", { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
  const isAllDay = !/T/.test(start);
  const to = end ? clockOf(end, timeZone) : null;
  if (isAllDay) {
    // Google gives the day after the last one.
    const last = to && new Date(to.getTime() - 86_400_000);
    return last && last > from ? `${day(from)} to ${day(last)}` : `${day(from)}, all day`;
  }
  if (!to) return `${day(from)}, ${hour(from)}`;
  return day(from) === day(to) ? `${day(from)}, ${hour(from)} to ${hour(to)}` : `${day(from)}, ${hour(from)} to ${day(to)}, ${hour(to)}`;
}

