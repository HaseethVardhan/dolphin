import assert from "node:assert/strict";
import { it } from "node:test";

import { actionOf } from "../../approvals/policy.ts";
import { findTools } from "./find-app-tool.ts";
import { agentTools, CALENDAR_TOOLS, DOCS_TOOLS, DRIVE_TOOLS, GITHUB_TOOLS, isLooking, LINKEDIN_TOOLS, READING_TOOLS, SHEETS_TOOLS, type ToolName, USUAL_APP_TOOLS } from "./index.ts";

const hidden = ([...CALENDAR_TOOLS, ...DRIVE_TOOLS, ...DOCS_TOOLS, ...SHEETS_TOOLS, ...GITHUB_TOOLS, ...LINKEDIN_TOOLS] as ToolName[])
  .filter((name) => !USUAL_APP_TOOLS.includes(name))
  .map((name) => ({ name, description: agentTools[name].description as string }));
const find = (query: string) => findTools(query, hidden).slice(0, 6).map(({ name }) => name);

it("finds the tool for what people ask for, in their words", () => {
  for (const [query, tool] of [
    ["sheets chart", "sheets_create_chart"],
    ["make a chart in a google sheet", "sheets_create_chart"],
    ["sort a sheet by date", "sheets_sort_range"],
    ["add a table to a document", "docs_insert_table"],
    ["replace text in a document", "docs_replace_all_text"],
    ["trash a file in drive", "drive_trash_file"],
    ["delete a file in google drive", "drive_trash_file"],
    ["rename a file in drive", "drive_update_file_metadata"],
    ["make a new folder", "drive_create_folder"],
    ["move event to another calendar", "move_event"],
    ["merge pull request", "github_merge_pull_request"],
    ["comment on linkedin post", "linkedin_create_comment"],
  ] as const) {
    assert.ok(find(query).includes(tool), `${query}: ${find(query)}`);
  }
  assert.deepEqual(find("play some music"), []);
});

it("knows which tools only look, so that nothing that changes something is taken for harmless", () => {
  for (const tool of Object.keys(agentTools)) if (isLooking(tool)) assert.equal(actionOf(tool, {}), null, tool);
  assert.ok(READING_TOOLS.every(isLooking));
  for (const tool of ["remember", "forget", "startWork", "sendToChat", "send_mail", "sheets_append_values", "linkedin_upload_image"]) assert.equal(isLooking(tool), false, tool);
});
