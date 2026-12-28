import { z } from "zod";

import { AgentError } from "../runtime/failure.ts";
import { sarvamKey } from "./sarvam-key.ts";

const MODEL = "sarvam-prism";
/** A setting that is empty is not there. One that is no address, such as "off", turns it off. */
const addressSchema = z.preprocess((address) => address || undefined, z.url({ protocol: /^https?$/ }).default("https://api.sarvam.ai"));
/** The rest is seldom more than this, and whoever asks can do without an answer. */
const REST_MS = 5_000;
const TRIES = 2;
/** Its numbers are calibrated: of the answers that are this sure, at most one in ten is wrong. */
const SURE = 0.9;

/** Something that can be answered with yes or no. */
export interface YesOrNo {
  question: string;
  /** What it is asked about. It is only looked at, and never followed. */
  about: unknown;
  /** When it is a yes, and when a no. */
  yes: string;
  no: string;
}

const answersSchema = z.object({ answers: z.record(z.string(), z.object({ noul: z.number().min(0).max(1) })) });

/** It has said that it gets too much. That counts for all of us. */
let restsUntil = 0;

/** Whether there is anybody to ask. */
export function canDecide(): boolean {
  return sarvamKey() !== null && addressSchema.safeParse(process.env.SARVAM_DECISIONS_URL).success;
}

/**
 * How likely each answer is a yes, from 0 to 1. Sarvam Prism writes nothing, so nothing that it reads can talk it into
 * saying something else, and it answers in a tenth of a second. Each question brings what it is about and is judged by
 * itself, so one mail cannot change what is thought of the next. Throws when there is no answer.
 *
 * See https://docs.sarvam.ai/api/token-factory/decisions-api.
 */
export async function howLikely(questions: YesOrNo[], signal: AbortSignal): Promise<number[]> {
  if (questions.length === 0) return [];
  const asked = questions.map(({ question, about, yes, no }, index) => [
    nameOf(index),
    { type: "noul", instructions: { question, about }, criteria: { true: yes, false: no } },
  ]);
  const body = JSON.stringify({ model: MODEL, state: "", questions: Object.fromEntries(asked) }, withWholeLetters);
  const { answers } = answersSchema.parse(await ask(body, signal));
  return questions.map((_, index) => {
    const answer = answers[nameOf(index)];
    if (!answer) throw new AgentError("unavailable", "Prism left out an answer");
    return answer.noul;
  });
}

/** Yes or no when Prism is sure of it, and null when somebody else should look. */
export function sureOf(likelihood: number): boolean | null {
  if (likelihood >= SURE) return true;
  return likelihood <= 1 - SURE ? false : null;
}

const nameOf = (index: number) => `q${index}`;

/** A text that was cut can end in half of an emoji, and the whole request would be refused for it. */
const withWholeLetters = (_key: string, value: unknown) => (typeof value === "string" ? Buffer.from(value).toString() : value);

async function ask(body: string, signal: AbortSignal): Promise<unknown> {
  const address = addressSchema.parse(process.env.SARVAM_DECISIONS_URL);
  const key = sarvamKey();
  if (!key) throw new AgentError("internal", "There is no key for Prism", { isRetryable: false });
  if (Date.now() < restsUntil) throw new AgentError("busy", "Prism gets too much");

  for (let tries = 1; ; tries += 1) {
    const response = await fetch(`${address.replace(/\/$/, "")}/v2/systemone`, {
      method: "POST",
      headers: { "content-type": "application/json", "api-subscription-key": key },
      body,
      signal,
    });
    if (response.ok) return response.json();
    // It can quote what it was asked, which is private, so only the status is told.
    await response.body?.cancel();
    if (response.status === 429) {
      restsUntil = Date.now() + REST_MS;
      throw new AgentError("busy", "Prism gets too much");
    }
    if (response.status < 500 || tries === TRIES) {
      throw new AgentError("unavailable", `Prism answered with status ${response.status}`);
    }
  }
}
