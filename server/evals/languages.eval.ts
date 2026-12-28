import "dotenv/config";

import { runAgent } from "../src/agent-core/index.ts";
import { openEars, openMouth } from "../src/calls/sarvam.ts";
import { languageToSpeak } from "../src/calls/heard.ts";
import { languageOf } from "../src/calls/spoken.ts";
import { voiceOf } from "../src/calls/voices.ts";

/**
 * Checks with the real models that a call works in each language: Bulbul says a question, Saaras hears it,
 * Sarvam 105B answers, and Bulbul says the answer. Each step has to stay in the language. It also asks the
 * same question in the chat. Costs a few rupees.
 *
 *   npm run eval:languages -- [part of a language's name]
 */
const QUESTIONS: { language: string; code: string; ask: string }[] = [
  { language: "Hindi", code: "hi-IN", ask: "आज मैं बहुत थक गया हूँ। रात के खाने में क्या बनाऊँ?" },
  { language: "Bengali", code: "bn-IN", ask: "আজ আমি খুব ক্লান্ত। রাতের খাবারে কী রান্না করব?" },
  { language: "Tamil", code: "ta-IN", ask: "இன்று எனக்கு மிகவும் சோர்வாக இருக்கிறது. இரவு உணவுக்கு என்ன சமைக்கலாம்?" },
  { language: "Telugu", code: "te-IN", ask: "ఈరోజు నేను చాలా అలసిపోయాను. రాత్రి భోజనానికి ఏమి వండాలి?" },
  { language: "Marathi", code: "mr-IN", ask: "आज मला खूप थकवा आला आहे. रात्रीच्या जेवणाला काय बनवू?" },
  { language: "Gujarati", code: "gu-IN", ask: "આજે હું બહુ થાકી ગયો છું. રાતના જમવામાં શું બનાવું?" },
  { language: "Kannada", code: "kn-IN", ask: "ಇವತ್ತು ನನಗೆ ತುಂಬಾ ಸುಸ್ತಾಗಿದೆ. ರಾತ್ರಿ ಊಟಕ್ಕೆ ಏನು ಮಾಡಲಿ?" },
  { language: "Malayalam", code: "ml-IN", ask: "ഇന്ന് എനിക്ക് വളരെ ക്ഷീണമാണ്. അത്താഴത്തിന് എന്ത് ഉണ്ടാക്കണം?" },
  { language: "Punjabi", code: "pa-IN", ask: "ਅੱਜ ਮੈਂ ਬਹੁਤ ਥੱਕ ਗਿਆ ਹਾਂ। ਰਾਤ ਦੇ ਖਾਣੇ ਵਿੱਚ ਕੀ ਬਣਾਵਾਂ?" },
  { language: "Odia", code: "od-IN", ask: "ଆଜି ମୁଁ ବହୁତ ଥକି ଯାଇଛି। ରାତି ଖାଇବାରେ କଣ ରାନ୍ଧିବି?" },
];

const HEARD_RATE = 16_000;
const SPOKEN_RATE = 24_000;
const CHUNK_MS = 40;
const PATIENCE_MS = 30_000;
/** Speech takes as long as it takes, so several languages are checked together. The account allows 60 requests a minute. */
const AT_ONCE = 5;
const VOICE = voiceOf({ voice: "ishita", pace: "natural" });

function speak(text: string, code: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const sounds: Buffer[] = [];
    const timer = setTimeout(() => reject(new Error("Bulbul said nothing")), PATIENCE_MS);
    const mouth = openMouth(
      VOICE,
      (sound) => sounds.push(sound),
      () => {
        clearTimeout(timer);
        mouth.close();
        resolve(Buffer.concat(sounds));
      },
      (why) => reject(new Error(why)),
    );
    mouth.say(text, code);
  });
}

/** From the rate of the voice to the rate of the ears. */
function resample(sound: Buffer): Buffer {
  const length = Math.floor(((sound.length / 2) * HEARD_RATE) / SPOKEN_RATE);
  const out = Buffer.alloc(length * 2);
  for (let index = 0; index < length; index++) {
    const at = (index * SPOKEN_RATE) / HEARD_RATE;
    const before = sound.readInt16LE(Math.floor(at) * 2);
    const after = sound.readInt16LE(Math.min(Math.ceil(at), sound.length / 2 - 1) * 2);
    out.writeInt16LE(Math.round(before + (after - before) * (at % 1)), index * 2);
  }
  return out;
}

/** Plays the sound at the speed of speech, as a microphone would. */
function hear(sound: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const heard: string[] = [];
    const chunk = (HEARD_RATE * 2 * CHUNK_MS) / 1_000;
    const room = Buffer.concat([Buffer.alloc(chunk * 8), sound, Buffer.alloc(chunk * 60)]);
    let at = 0;
    const finish = () => {
      clearInterval(clock);
      ears.close();
    };
    const ears = openEars(
      (event) => {
        if (event.type === "said") heard.push(event.text);
      },
      (why) => {
        finish();
        reject(new Error(why));
      },
    );
    const clock = setInterval(() => {
      if (at < room.length) {
        ears.hear(room.subarray(at, at + chunk));
        at += chunk;
        return;
      }
      finish();
      resolve(heard.join(" ").trim());
    }, CHUNK_MS);
  });
}

async function answer(said: string, isCall: boolean): Promise<string> {
  let text = "";
  const line = { sendToChat: async () => {}, endCall: () => {}, dropCard: async () => [], cards: { isWaiting: false, isDone: false } };
  const events = runAgent({
    history: [{ role: "user", content: said }],
    ...(isCall && { role: "caller", line, style: { language: languageToSpeak([said]), isWoman: VOICE.isWoman } }),
    timeZone: "Asia/Kolkata",
  });
  for await (const event of events) {
    if (event.type === "text") text += event.text;
    if (event.type === "rewind") text = event.text;
    if (event.type === "failed") throw new Error(event.failure.message);
  }
  return text.trim();
}

/** The same question on a call and in the chat. Returns what went wrong. */
async function check({ code, ask }: (typeof QUESTIONS)[number]): Promise<{ problems: string[]; lines: string[] }> {
  const heard = await hear(resample(await speak(ask, code)));
  const said = heard ? await answer(heard, true) : "";
  const spoken = said ? await speak(said, languageOf(said)) : Buffer.alloc(0);
  const written = await answer(ask, false);
  const problems = [
    ...(languageOf(heard) === code ? [] : ["hears another language"]),
    ...(languageOf(said) === code ? [] : ["answers the call in another language"]),
    ...(spoken.length > SPOKEN_RATE ? [] : ["says nothing"]),
    ...(languageOf(written) === code ? [] : ["writes in another language"]),
  ];
  return {
    problems,
    lines: [`asked   ${ask}`, `heard   ${heard}`, `said    ${said} (${(spoken.length / 2 / SPOKEN_RATE).toFixed(1)} s)`, `wrote   ${written.replace(/\s+/g, " ").slice(0, 160)}`],
  };
}

const wanted = (process.argv[2] ?? "").toLowerCase();
const cases = QUESTIONS.filter(({ language }) => language.toLowerCase().includes(wanted));
const waiting = [...cases];
let good = 0;

async function work(): Promise<void> {
  for (let one = waiting.shift(); one; one = waiting.shift()) {
    const { problems, lines } = await check(one).catch((error: unknown) => ({ problems: [String(error)], lines: [] }));
    if (problems.length === 0) good++;
    const verdict = problems.length === 0 ? `good    ${one.language}` : `BROKEN  ${one.language}: ${problems.join(", ")}`;
    console.log(["", verdict, ...lines.map((line) => `        ${line}`)].join("\n"));
  }
}

await Promise.all(Array.from({ length: AT_ONCE }, work));
console.log(`\n${good} of ${cases.length} languages work`);
process.exit(cases.length > 0 && good === cases.length ? 0 : 1);
