import type { ToolCall } from "../agent-core/index.ts";
import type { Pins } from "../connectors/reply-info.ts";
import type { Card } from "./approval.ts";
import { describeDocument } from "./cards/document.ts";
import { describeEvent } from "./cards/event.ts";
import { describeFile } from "./cards/file.ts";
import { describeMail } from "./cards/mail.ts";
import { describePost } from "./cards/post.ts";
import { describeRepository } from "./cards/repository.ts";
import { asInput, type CardContext, type Description, type Detail, listOf, plain, textOf } from "./cards/values.ts";
import type { Action } from "./policy.ts";

export { targetOf } from "./cards/document.ts";

const LONGEST_VALUE = 300;
const LONGEST_TEXT = 20_000;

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
  linkedin_upload_video: "Upload this video to LinkedIn?",
  linkedin_create_comment: "Publish this comment?",
  linkedin_delete_comment: "Delete this comment?",
  linkedin_delete_post: "Delete this post?",
};
/** For the many small tools of these two, which are all about one file. */
const QUESTIONS_BY_ACTION: Record<string, string> = {
  "google_docs.edit": "Edit this document?",
  "google_docs.delete": "Delete or replace text in this document?",
  "google_sheets.edit": "Edit this spreadsheet?",
  "google_sheets.share": "Put this spreadsheet in another place?",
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

/** What the button says when it cannot be taken back, or takes something away. */
const YES: Record<string, string> = { delete: "Delete", trash: "Move to trash", merge: "Merge" };
const YES_BY_TOOL: Record<string, string> = {
  docs_update_document_markdown: "Replace all",
  docs_update_document_section_markdown: "Replace",
  docs_update_existing_document: "Change it",
  docs_replace_all_text: "Replace",
  sheets_find_replace: "Replace",
  sheets_clear_values: "Empty them",
  sheets_batch_clear_values: "Empty them",
};

export function questionOf({ tool, input }: Pick<ToolCall, "tool" | "input">, { app, id }: Action): string {
  const values = asInput(input);
  if (tool === "organize_mail") {
    const [one, more] = MAIL_QUESTIONS[textOf(values.change) ?? ""] ?? ["Change this mail?", "Change these mails?"];
    return listOf(values.threadIds).length > 1 ? more : one;
  }
  if (tool === "draft_mail" && textOf(values.draftId)) return "Change this draft?";
  if (tool === "patch_event" && values.status === "cancelled") return "Cancel this event?";
  if (tool === "patch_event" && textOf(values.rsvpResponse)) return "Answer this invitation?";
  if (tool === "github_create_pull_request_review" && !textOf(values.event)) return "Save this review without sending it?";
  return QUESTIONS[tool] ?? QUESTIONS_BY_ACTION[`${app}.${id}`] ?? "May Dolphin do this?";
}

/**
 * What Dolphin wants to do, the way the user would say it: names and not ids, and all of what will be written. `pins` is
 * what has to be the same when it is done. Throws when the user could not know what they agree to.
 */
export async function cardOf(call: ToolCall, action: Action, context: CardContext): Promise<{ card: Card; pins?: Pins }> {
  const input = asInput(call.input);
  const { details, text: whole = null, warnings = [], hint = null, pins } = await describe(call.tool, input, action, context);
  const text = whole?.trim() ? shown(whole.trim()) : null;
  const isCut = text !== null && text.length > LONGEST_TEXT;
  const warning = [...warnings, isCut && "This is only the beginning of it. All of it is longer than what fits here."].filter(Boolean).join(" ");
  const isRisky = ["delete", "trash", "merge"].includes(action.id);
  return {
    card: {
      title: questionOf(call, action),
      details: details.flatMap(toDetail),
      text: isCut ? `${text.slice(0, LONGEST_TEXT)}…` : text,
      hint: warning || hint,
      isWarning: warning !== "",
      isRisky,
      yes: isRisky ? (YES_BY_TOOL[call.tool] ?? (call.tool === "organize_mail" && input.change === "mark_spam" ? "Mark as spam" : (YES[action.id] ?? null))) : null,
    },
    pins,
  };
}

async function describe(tool: string, input: Record<string, unknown>, action: Action, context: CardContext): Promise<Description> {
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

function toDetail({ label, value, isWhole }: Detail): { label: string; value: string }[] {
  const lines = (value ?? "").split("\n").map(plain).filter(Boolean).join("\n");
  if (!lines) return [];
  return [{ label, value: isWhole || lines.length <= LONGEST_VALUE ? lines : `${lines.slice(0, LONGEST_VALUE)}…` }];
}

/** Signs that hide words, or turn their direction, are made visible. */
function shown(text: string): string {
  return text.replace(/[\u202a-\u202e\u2066-\u2069\u{e0000}-\u{e007f}]/gu, "\ufffd");
}
