import { z } from "zod";

/**
 * The voices that a user can choose from. All of them were understood without a mistake in English, Hindi and
 * a mix of both. The app has the same list, with a sample of each.
 */
const VOICES = {
  shubh: { speaker: "shubh_enhi_companion", isWoman: false },
  rahul: { speaker: "rahul_hi_conversational", isWoman: false },
  aayan: { speaker: "aayan_hi_conversational", isWoman: false },
  ishita: { speaker: "ishita_enhi_companion", isWoman: true },
  simran: { speaker: "simran_enhi_companion", isWoman: true },
  sanchita: { speaker: "sanchita_enhi_companion", isWoman: true },
};
type VoiceId = keyof typeof VOICES;

const PACES = { relaxed: 0.9, natural: 1, quick: 1.15 };

/** What the app does not say, or says wrong, is as it comes. */
export const voiceSchema = z.object({
  voice: z.enum(Object.keys(VOICES) as [VoiceId, ...VoiceId[]]).catch("ishita"),
  pace: z.enum(["relaxed", "natural", "quick"]).catch("natural"),
});

export interface Voice {
  /** The name that Sarvam has for it. */
  speaker: string;
  isWoman: boolean;
  pace: number;
}

export function voiceOf({ voice, pace }: z.infer<typeof voiceSchema>): Voice {
  return { ...VOICES[voice], pace: PACES[pace] };
}
