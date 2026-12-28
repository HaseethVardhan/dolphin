import assert from "node:assert/strict";
import { it } from "node:test";

import type { ToolResultPart } from "ai";

import { correctionOf } from "./promise.ts";

const resultOf = (output: ToolResultPart["output"], toolName = "sendToChat") => ({
  type: "tool-result" as const,
  toolCallId: "1",
  toolName,
  output,
});
const isOnlyPromised = (...given: Parameters<typeof correctionOf>) => correctionOf(...given) !== null;
const says = (text: string) => isOnlyPromised([{ role: "assistant", content: text }]);

it("knows when Dolphin says that it does something and does not", () => {
  for (const text of [
    "I am searching for the coding benchmarks right now. One moment.",
    "Got them. Sending now.",
    "Done, it is in the chat.",
    "Let me check that for you.",
    "ठीक है, अभी internships ढूँढ लेता हूँ।",
    "भेज दिया, chat में आ गया।",
    "[endCall] Bye!",
    "I'll make sure to remember that you're allergic to peanuts.",
    "Got it, I'll always tell you prices in rupees from now on.",
    "Done, I've set a reminder for six.",
    "Hmm, I don't actually remember that one. Do you know when it is?",
    "I don't have anything saved about your sister.",
    "मुझे याद नहीं है।",
    "Got it. That's gone for good.",
    "Okay, I've deleted that.",
    "हो गया, हटा दिया है।",
    "ठीक है, मैं याद रखूँगी।",
    "कल सुबह याद दिला दूँगा।",
  ]) {
    assert.equal(says(text), true, text);
  }
  for (const text of [
    "I'm looking forward to it!",
    "I'm sure you'll find a good one.",
    "I'll be honest, I'd put my money on India.",
    "Let me put it this way: go for the blue one.",
    "I am telling you, start early.",
    "I'm good at that, start with a joke.",
    "I don't see it that way. Tea is better.",
    "I don't have anything against pizza.",
    "Haha, I'm not going to check if you ate.",
    "Sounds good. I'm in, let's start.",
    "I'm happy they got it started on time.",
    "मुझे पता है, मैं भी यही सोच रही हूँ।",
    "अरे पता है क्या, मैं भी यही कहती हूँ।",
    "मैं search history के बारे में नहीं जानती हूँ।",
  ]) {
    assert.equal(says(text), false, text);
  }
  for (const text of [
    "I'll quickly look that up.",
    "I'm just going to check the weather for you.",
    "Let me see, I'll find you a good one.",
    "I'll put it in the chat.",
    "I'll start on that now, I'm starting the research.",
    "I'm pulling up your calendar.",
    "Give me a second, I'll get that for you.",
    "मैं अभी पता करती हूँ।",
    "I don't have anything on that.",
  ]) {
    assert.equal(says(text), true, text);
  }
  for (const text of ["Canberra. Everyone thinks it's Sydney.", "Ugh, that sounds rough.", "अरे वाह, बढ़िया!", "I remember that trip.", "Oh no, is your phone gone?", "When should I set the reminder for?", "Want me to set a reminder for that?", "Should I say I've deleted it?", "You set a reminder to drink water.", "I can set reminders and save things for you.", "Your reminder's set for six.", "You have a reminder at six."]) {
    assert.equal(says(text), false, text);
  }
});

it("knows when Dolphin says that something was sent and nothing was", () => {
  for (const text of [
    "Yep, it's sent.",
    "Sent!",
    "Done, sent it to Priya.",
    "I've emailed them.",
    "The mail is on its way.",
    "Okay, I'll email Priya now.",
    "All done, I added it to your calendar.",
    "हाँ, भेज दिया।",
    "Mail हो गया।",
  ]) {
    assert.match(correctionOf([{ role: "assistant", content: text }]) ?? "", /Call it now/, text);
  }
  for (const text of ["It was sent on Friday.", "Ravi sent you a mail about lunch.", "I'm not great with email.", "Should I say it's sent?", "You have a meeting at five."]) {
    assert.equal(says(text), false, text);
  }
});

it("goes by what came of the card on the screen", () => {
  const claim = [{ role: "assistant" as const, content: "Yep, it's sent." }];
  assert.match(correctionOf(claim, { isWaiting: true, isDone: false }) ?? "", /waits on their screen/);
  // It was: "Did you send it?" Otherwise it may be something that was only just asked for.
  assert.equal(correctionOf(claim, { isWaiting: false, isDone: true }, "Did you send it?"), null);
  assert.match(correctionOf(claim, { isWaiting: false, isDone: true }, "Now mail Ravi.") ?? "", /Look at the list/);
  assert.match(correctionOf(claim, { isWaiting: true, isDone: true }, "Did Kim's go out?") ?? "", /Look at the list/);
  const asked = { role: "tool" as const, content: [resultOf({ type: "json", value: { status: "waiting_for_approval" } }, "send_mail")] };
  assert.match(correctionOf([asked, ...claim]) ?? "", /waits on their screen/);
  // It has only looked, and what it found is no proof that anything was sent.
  const found = { role: "tool" as const, content: [resultOf({ type: "json", value: { mails: [] } }, "search_mail")] };
  assert.match(correctionOf([found, ...claim]) ?? "", /Call it now/);
});

it("does not mind when it was done", () => {
  const steps = [
    { role: "assistant" as const, content: "Sending it." },
    { role: "tool" as const, content: [resultOf({ type: "json", value: { status: "It is in the chat." } })] },
    { role: "assistant" as const, content: "Done, it is in the chat." },
  ];
  assert.equal(isOnlyPromised(steps), false);
});

it("does not take a call that failed or changed nothing for done", () => {
  const after = (output: ToolResultPart["output"], content: string, tool = "forget") =>
    isOnlyPromised([{ role: "tool", content: [resultOf(output, tool)] }, { role: "assistant", content }]);
  assert.equal(after({ type: "error-text", value: "No such tool" }, "Done, I sent it to the chat."), true);
  const found = { type: "json" as const, value: { deleted: false, candidates: [{ id: "1" }] } };
  assert.equal(after(found, "It's gone for good now."), true);
  // It looked, as it said, and now waits for the user.
  assert.equal(after(found, "Let me find that. I found your peanut allergy. Should I delete it?"), false);
  const time = { type: "json" as const, value: { dateTime: "2026-12-26T18:00:00+05:30" } };
  assert.equal(after(time, "Done, I'll remind you in ten minutes.", "getCurrentTime"), true);
  assert.equal(after(time, "Let me check. It is six.", "getCurrentTime"), false);
  assert.equal(after({ type: "json", value: { deleted: true } }, "It's gone for good now."), false);
});
