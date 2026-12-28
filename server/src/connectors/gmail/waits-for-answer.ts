import { howLikely, type YesOrNo } from "../../agent-core/providers/prism.ts";
import type { Mail } from "./gmail-client.ts";

/** The user waits for this with the rest of the answer, and on a call every bit of it is heard. */
const PATIENCE_MS = 1_500;
/** What somebody wants is said in the first lines, and what they answer to stands below. */
const FIRST_WORDS = 1_500;
/** `npm run eval:prism` has what these came from. In between it is for the user to say. */
const LIKELY = 0.7;
const UNLIKELY = 0.3;

const QUESTION: Omit<YesOrNo, "about"> = {
  question: "Does whoever wrote this mail wait for an answer from the person who got it?",
  yes: "A person asks them something, or waits for a decision, a confirmation or something from them",
  no: "It is only information, thanks, an advertisement, a newsletter, a receipt, a code or an automatic message",
};

export type Waits = "yes" | "no" | "maybe";

/**
 * Whether somebody waits for an answer to each of these mails. It goes by the mail alone, so it does not say whether the
 * user has answered since. Undefined for what the user wrote themselves. Throws when nobody can tell.
 */
export async function waitForAnswer(mails: Mail[], isOwn: (mail: Mail) => boolean, signal: AbortSignal): Promise<(Waits | undefined)[]> {
  const received = mails.filter((mail) => !mail.isDraft && !isOwn(mail));
  const questions = received.map(({ from, subject, text }) => ({
    ...QUESTION,
    about: { from, subject, text: text.slice(0, FIRST_WORDS) },
  }));
  const likely = await howLikely(questions, AbortSignal.any([signal, AbortSignal.timeout(PATIENCE_MS)]));
  const waits = new Map(received.map((mail, index) => [mail, inWords(likely[index]!)]));
  return mails.map((mail) => waits.get(mail));
}

function inWords(likelihood: number): Waits {
  if (likelihood >= LIKELY) return "yes";
  return likelihood <= UNLIKELY ? "no" : "maybe";
}
