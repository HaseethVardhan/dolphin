import "dotenv/config";

import { setTimeout as delay } from "node:timers/promises";

import { languageOf } from "../src/calls/spoken.ts";
import { BYTES_A_SECOND, openWriter } from "../src/dictation/dictate.ts";
import { voiceOf } from "./made-voice.ts";

/**
 * Checks with the real Sarvam Dictate that messages can be spoken: in each language, as one short word, with slips of the
 * tongue, and with sound that comes all at once after a line was gone. Bulbul speaks. Costs about two rupees.
 *
 *   npm run eval:dictate -- [part of a case's name]
 */
interface Case {
  name: string;
  code: string;
  says: string[];
  /** All of these have to be in the text. */
  has?: RegExp[];
  lacks?: RegExp;
  /** How many times faster than speech it comes. */
  speed?: number;
}

const CASES: Case[] = [
  { name: "English, corrected", code: "en-IN", says: ["Um, let's meet on Tuesday, no sorry, Wednesday at the main office."], has: [/wednesday/i, /main office/i], lacks: /\bum\b|tuesday/i },
  { name: "Hinglish", code: "hi-IN", says: ["कल शाम को meeting है, please मुझे reminder भेज देना।"], has: [/meeting/i, /reminder/i, /शाम/] },
  { name: "Hindi", code: "hi-IN", says: ["आज मैं बहुत थक गया हूँ। रात के खाने में क्या बनाऊँ?"], has: [/थक/] },
  { name: "Bengali", code: "bn-IN", says: ["আজ আমি খুব ক্লান্ত। রাতের খাবারে কী রান্না করব?"], has: [/ক্লান্ত/] },
  { name: "Tamil", code: "ta-IN", says: ["இன்று எனக்கு மிகவும் சோர்வாக இருக்கிறது. இரவு உணவுக்கு என்ன சமைக்கலாம்?"], has: [/இரவு/] },
  { name: "Telugu", code: "te-IN", says: ["ఈరోజు నేను చాలా అలసిపోయాను. రాత్రి భోజనానికి ఏమి వండాలి?"], has: [/రాత్రి/] },
  { name: "Marathi", code: "mr-IN", says: ["आज मला खूप थकवा आला आहे. रात्रीच्या जेवणाला काय बनवू?"], has: [/थकवा/] },
  { name: "Gujarati", code: "gu-IN", says: ["આજે હું બહુ થાકી ગયો છું. રાતના જમવામાં શું બનાવું?"], has: [/થાકી/] },
  { name: "Kannada", code: "kn-IN", says: ["ಇವತ್ತು ನನಗೆ ತುಂಬಾ ಸುಸ್ತಾಗಿದೆ. ರಾತ್ರಿ ಊಟಕ್ಕೆ ಏನು ಮಾಡಲಿ?"], has: [/ರಾತ್ರಿ/] },
  { name: "Malayalam", code: "ml-IN", says: ["ഇന്ന് എനിക്ക് വളരെ ക്ഷീണമാണ്. അത്താഴത്തിന് എന്ത് ഉണ്ടാക്കണം?"], has: [/ക്ഷീണ/] },
  { name: "Punjabi", code: "pa-IN", says: ["ਅੱਜ ਮੈਂ ਬਹੁਤ ਥੱਕ ਗਿਆ ਹਾਂ। ਰਾਤ ਦੇ ਖਾਣੇ ਵਿੱਚ ਕੀ ਬਣਾਵਾਂ?"], has: [/ਰਾਤ/] },
  { name: "Odia", code: "od-IN", says: ["ଆଜି ମୁଁ ବହୁତ ଥକି ଯାଇଛି। ରାତି ଖାଇବାରେ କଣ ରାନ୍ଧିବି?"], has: [/ରାତି/] },
  { name: "one word: Yes", code: "en-IN", says: ["Yes."], has: [/yes/i] },
  { name: "one word: haan", code: "hi-IN", says: ["हाँ"], has: [/हाँ|हां|haan/i] },
  // Sarvam lost some of it now and then, so once is not enough.
  ...Array.from({ length: 5 }, (_, index): Case => ({ name: `all at once ${index + 1}`, code: "en-IN", speed: 1_000, says: ["Please book a table for four at eight.", "Also call the electrician about the fan.", "And tell Rohan that the invoice is ready."], has: [/table/i, /electrician/i, /invoice/i] })),
];
/** What the account allows, and people speak at the same time too. */
const APART_MS = 150;
const PIECE = BYTES_A_SECOND / 25;

/** The faint sound of a room: a microphone never gives nothing at all. */
function room(ms: number): Buffer {
  const sound = Buffer.alloc((ms * BYTES_A_SECOND) / 1_000);
  for (let at = 0; at < sound.length; at += 2) sound.writeInt16LE(Math.round((Math.random() - 0.5) * 40), at);
  return sound;
}

async function write({ code, says, speed = 1 }: Case): Promise<{ text: string; ms: number }> {
  const voices = await Promise.all(says.map((text) => voiceOf(text, code)));
  const sound = Buffer.concat([room(300), ...voices.flatMap((voice) => [voice, room(1_300)]).slice(0, -1), room(100)]);
  return new Promise((resolve, reject) => {
    let text = "";
    let finishedAt = 0;
    const writer = openWriter({
      onReady: () => {},
      onWords: () => {},
      onText: (next) => (text = `${text} ${next}`.trim()),
      onDone: () => resolve({ text, ms: Date.now() - finishedAt }),
      onLost: (why) => reject(new Error(why)),
    });
    void (async () => {
      const startedAt = Date.now();
      for (let at = 0; at < sound.length; at += PIECE) {
        writer.hear(sound.subarray(at, at + PIECE));
        const wait = startedAt + (at / BYTES_A_SECOND / speed) * 1_000 - Date.now();
        if (wait > 2) await delay(wait);
      }
      finishedAt = Date.now();
      writer.finish();
    })();
  });
}

const cases = CASES.filter(({ name }) => name.toLowerCase().includes((process.argv[2] ?? "").toLowerCase()));
const results = await Promise.all(
  cases.map(async (one, index) => {
    await delay(index * APART_MS);
    const { text, ms } = await write(one).catch((error: unknown) => ({ text: `broke: ${String(error)}`, ms: 0 }));
    const isWhole = (one.has ?? []).every((words) => words.test(text)) && !one.lacks?.test(text);
    // English words are written in English letters, so only the rest says which language it is.
    const isRight = isWhole && (one.name.startsWith("one word") || languageOf(text) === one.code);
    console.log(`${isRight ? "good  " : "BROKEN"} ${one.name.padEnd(20)} ${String(ms).padStart(5)} ms  ${text}`);
    return isRight;
  }),
);
const good = results.filter(Boolean).length;
console.log(`\n${good} of ${cases.length} are written down right. The time is from the last sound to the whole text.`);
process.exit(cases.length > 0 && good === cases.length ? 0 : 1);
