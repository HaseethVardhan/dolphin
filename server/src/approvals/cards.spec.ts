import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHANGING_ON_A_CALL, LOOKING_ON_A_CALL } from "../agent-core/index.ts";
import { cardOf, questionOf, targetOf, whenOf } from "./cards.ts";
import { ACTIONS, actionOf, isAction, toolsThatAsk } from "./policy.ts";

const card = (tool: string, input: object) => {
  const action = actionOf(tool, input);
  assert.ok(action, tool);
  return cardOf({ callId: "1", tool, input }, action, { plugins: {}, timeZone: "Asia/Kolkata", mail: null });
};
const valueOf = async (tool: string, input: object, label: string) =>
  (await card(tool, input)).details.find((detail) => detail.label === label)?.value;

describe("what Dolphin asks about", () => {
  it("has a question for every tool that changes something", () => {
    const inputs = [{}, { change: "archive" }, { change: "trash" }, { attendees: ["a@example.com"] }];
    for (const tool of toolsThatAsk()) {
      for (const input of inputs) {
        const action = actionOf(tool, input);
        assert.ok(action && isAction(action.app, action.id), tool);
        assert.doesNotMatch(questionOf({ tool, input }, action), /May Dolphin/, tool);
      }
    }
  });

  it("asks on a call for all that changes something there, and for nothing else", () => {
    for (const tool of CHANGING_ON_A_CALL) assert.ok(actionOf(tool, {}), tool);
    for (const tool of LOOKING_ON_A_CALL) assert.equal(actionOf(tool, {}), null, tool);
  });

  it("knows what is more than it looks", () => {
    assert.equal(actionOf("organize_mail", { change: "archive" })?.id, "organize");
    assert.equal(actionOf("organize_mail", { change: "mark_spam" })?.id, "trash");
    assert.equal(actionOf("create_event", { summary: "Lunch" })?.id, "create");
    assert.equal(actionOf("create_event", { attendees: ["ravi@example.com"] })?.id, "invite");
    assert.equal(actionOf("patch_event", { status: "cancelled", attendees: ["ravi@example.com"] })?.id, "delete");
  });

  it("asks about nothing that only reads, and nothing that is no tool of an app", () => {
    for (const tool of ["search_mail", "drive_find_file", "sheets_get_values", "github_get_issue", "searchWeb", "remember", "constructor"]) {
      assert.equal(actionOf(tool, {}), null, tool);
    }
    assert.equal(isAction("gmail", "toString"), false);
    assert.ok(Object.values(ACTIONS.gmail).every((label) => /^[A-Z]/.test(label)));
  });
});

describe("cards", () => {
  it("says when something is, on the clock of the user", () => {
    assert.equal(whenOf("2027-01-02T13:00:00", "2027-01-02T14:30:00"), "Sat, 2 Jan 2027, 1:00 pm to 2:30 pm");
    assert.equal(whenOf("2027-01-02T07:30:00Z", null, "Asia/Kolkata"), "Sat, 2 Jan 2027, 1:00 pm");
    assert.equal(whenOf("2027-01-02T13:00:00+05:30", null, "America/New_York"), "Sat, 2 Jan 2027, 1:00 pm");
    assert.equal(whenOf("2027-01-02", "2027-01-03"), "Sat, 2 Jan 2027, all day");
    assert.equal(whenOf("2027-01-02", "2027-01-05"), "Sat, 2 Jan 2027 to Mon, 4 Jan 2027");
    assert.equal(whenOf("2027-01-02T23:00:00", "2027-01-03T01:00:00"), "Sat, 2 Jan 2027, 11:00 pm to Sun, 3 Jan 2027, 1:00 am");
    assert.equal(whenOf("tomorrow"), "tomorrow");
    assert.equal(whenOf(null), null);
  });

  it("names the guests of an event, how long it is and how often it comes", async () => {
    const input = {
      summary: "Standup",
      startDatetime: "2027-01-04T09:00:00",
      eventDurationMinutes: 15,
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"],
      attendees: ["ravi@example.com", { email: "priya@example.com" }],
    };
    assert.deepEqual((await card("create_event", input)).details, [
      { label: "Event", value: "Standup" },
      { label: "When", value: "Mon, 4 Jan 2027, 9:00 am to 9:15 am" },
      { label: "Repeats", value: "Every week on Monday" },
      { label: "Guests", value: "ravi@example.com, priya@example.com" },
    ]);
  });

  it("says plainly when a file is opened to everyone, or given away", async () => {
    const open = await card("drive_create_permission", { file_id: "f", type: "anyone", role: "writer" });
    assert.match(open.hint ?? "", /Everyone who gets the link/);
    assert.equal(await valueOf("drive_create_permission", { file_id: "f", type: "anyone", role: "writer" }, "They can"), "Edit");
    const given = await card("drive_create_permission", { file_id: "f", type: "user", role: "owner", email_address: "x@example.com", transfer_ownership: true });
    assert.match(given.hint ?? "", /belong to them/);
  });

  it("shows what will stand in the cells, and says that a document is overwritten", async () => {
    const sheet = await card("sheets_update_values", { spreadsheet_id: "s", range: "Bills!A1", values: [["Power", 1840], ["Fibre", null]] });
    assert.equal(sheet.text, "Power  ·  1840\nFibre  ·");
    const document = await card("docs_update_document_markdown", { id: "d", markdown: "# New" });
    assert.match(document.hint ?? "", /takes the place of everything/);
    assert.equal(document.text, "# New");
    assert.equal(targetOf({ id: "d" }), "d");
  });

  it("shows the words of a post, and who sees it", async () => {
    const post = await card("linkedin_create_post", { author: "urn:li:person:1", commentary: "We opened!" });
    assert.deepEqual([post.text, post.details], ["We opened!", [{ label: "Seen by", value: "Anyone" }]]);
  });

  it("copes with whatever the model writes", async () => {
    for (const tool of toolsThatAsk()) {
      for (const input of [null, [], "x", { values: 3, threadIds: "t", attendees: [null], parents: {}, data: [1], recurrence: [7] }]) {
        const { title } = await card(tool, input as object);
        assert.ok(title.endsWith("?"), tool);
      }
    }
  });

  it("does not grow without end", async () => {
    const { text, details } = await card("send_mail", { to: ["a@example.com"], subject: "s".repeat(999), body: "b".repeat(50_000) });
    assert.ok((text ?? "").length <= 20_001);
    assert.ok((details.find(({ label }) => label === "Subject")?.value ?? "").length <= 301);
  });
});
