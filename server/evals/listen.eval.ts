import "dotenv/config";

import { setTimeout as delay } from "node:timers/promises";

import { Conversation, type Thought } from "../src/calls/conversation.ts";
import { openEars, openMouth, SPOKEN_RATE } from "../src/calls/sarvam.ts";
import { isWordsOfUser } from "../src/calls/transcript.ts";
import { RATE, voiceOf } from "./made-voice.ts";

/**
 * Whether Dolphin hears people in the rooms where they really call from. One conversation is held in each room at the same
 * time, with the real ears and voice of Sarvam and in real time. The answers are written here, so only listening and
 * taking turns is tried. It needs no server, takes a minute, and costs about five rupees.
 *
 *   npm run eval:listen -- [part of a room's name]
 */
type Act = {
  says: (string | number)[];
  /** What has to be in the words that Dolphin answers. Null when they must not stop it. */
  heard: RegExp | null;
  /** While Dolphin speaks, or after it. */
  isMeanwhile?: boolean;
  language?: string;
};

const ACTS: Act[] = [
  { says: ["मुझे कल सुबह दिल्ली जाना है"], heard: /delhi|dilli|दिल्ली/iu },
  { says: ["हाँ"], heard: /haan|हाँ|हां|yes/iu },
  // A pause of 0.9 seconds in the middle of a sentence.
  { says: ["मुझे एक train चाहिए और", 0.9, "दो लोगों के लिए hotel"], heard: /train.*hotel/iu },
  { says: ["हाँ हाँ"], heard: null, isMeanwhile: true },
  { says: ["no"], heard: /\bno\b|नो/iu, language: "en-IN" },
  { says: ["रुको, इतना नहीं चाहिए"], heard: /ruko|रुको/iu, isMeanwhile: true },
];
const ANSWERS = [
  "ठीक है, कल सुबह की train देखूँ?",
  "अच्छा, और कुछ चाहिए सफ़र के लिए?",
  "देखो, तीन अच्छे options हैं। पहला वाला सबसे सस्ता है, लेकिन station से थोड़ा दूर है। दूसरा बीच में है और उसमें नाश्ता भी मिलता है। क्या मैं पहला वाला book कर दूँ?",
  "ठीक है, फिर नहीं करते। वैसे एक और बात, वहाँ इस हफ़्ते बहुत ठंड है, तो गरम कपड़े रख लेना, और सुबह की train थोड़ी देर से चलती है, इसलिए आराम से निकलना।",
  "अच्छा ठीक है, छोटा रखता हूँ।",
];
const NEWS = "आज के मुख्य समाचार। प्रधानमंत्री ने कहा कि देश की अर्थव्यवस्था तेज़ी से बढ़ रही है और नई योजनाएँ जल्द लागू होंगी। मौसम विभाग ने अगले तीन दिनों तक भारी बारिश की चेतावनी दी है।";
const SHOP = "भैया ज़रा सुनना, वो वाला दिखाओ। कितने का है? अरे इतना महंगा, थोड़ा कम करो ना। अच्छा दो ले लेंगे।";

/** How loud the user is. Everything else is so many dB below that. */
const USER = 2_300;
const below = (db: number) => USER * 10 ** (-db / 20);
const LONGEST_S = 50;
const SAMPLES = LONGEST_S * RATE;
const BLOCK_MS = 40;
const EDGE_S = 0.15;
/** From the server to the loudspeaker, and back into the microphone. */
const ON_THE_WAY_MS = 160;

const loudnessOf = (sound: ArrayLike<number>) => Math.sqrt(Array.from(sound).reduce((sum, one) => sum + one ** 2, 0) / Math.max(1, sound.length));
function scaled(sound: Float32Array, to: number): Float32Array {
  const change = to / loudnessOf(sound);
  return sound.map((one) => one * change);
}
const samplesOf = (sound: Buffer) => Float32Array.from(new Int16Array(sound.buffer.slice(sound.byteOffset, sound.byteOffset + sound.length)));
const round = (sound: Float32Array) => Float32Array.from({ length: SAMPLES }, (_, at) => sound[at % sound.length] ?? 0);

/** What somebody says, without the silence around it. Its edges stay: without its soft beginning, "haan" is "ah". */
async function spoken(text: string, language: string, speaker: string): Promise<Float32Array> {
  const sound = samplesOf(await voiceOf(text, language, speaker));
  const least = loudnessOf(sound) / 5;
  const first = sound.findIndex((one) => Math.abs(one) > least);
  const last = sound.length - Array.from(sound).reverse().findIndex((one) => Math.abs(one) > least);
  return sound.slice(Math.max(0, first - RATE * EDGE_S), last + RATE * EDGE_S);
}

/** A rumble that swells, with a horn now and then. */
function road(): Float32Array {
  const sound = new Float32Array(SAMPLES);
  let rumble = 0;
  for (let at = 0; at < SAMPLES; at += 1) {
    rumble = rumble * 0.985 + (Math.random() * 2 - 1) * 0.15;
    const swell = 0.6 + 0.4 * Math.sin((2 * Math.PI * at) / RATE / 5.3);
    const horn = at % (RATE * 6) < RATE * 0.45 ? 0.5 * Math.sin((2 * Math.PI * 420 * at) / RATE) : 0;
    sound[at] = (rumble + (Math.random() * 2 - 1) * 0.1) * swell + horn;
  }
  return sound;
}

interface Room {
  noise: Float32Array;
  /** How much of Dolphin comes back from the loudspeaker, as loud as this. */
  echo: number;
}

async function rooms(): Promise<Record<string, Room>> {
  const [news, shop] = await Promise.all([spoken(NEWS, "hi-IN", "shubh_enhi_companion"), spoken(SHOP, "hi-IN", "ishita_enhi_companion")]);
  const [one, other] = [round(scaled(news, 1)), round(scaled(shop, 1))];
  const people = one.map((sample, at) => sample + (other[(at + 9_000) % SAMPLES] ?? 0));
  const quiet = scaled(road(), below(45));
  return {
    "a quiet room": { noise: quiet, echo: 0 },
    "a television, 14 dB softer": { noise: scaled(people, below(14)), echo: 0 },
    "a television, 10 dB softer": { noise: scaled(one, below(10)), echo: 0 },
    "a road with horns, 12 dB softer": { noise: scaled(road(), below(12)), echo: 0 },
    "a loudspeaker and a weak echo canceller": { noise: quiet, echo: below(14) },
    "a television and a weak echo canceller": { noise: scaled(people, below(14)), echo: below(16) },
  };
}

async function talkIn({ noise, echo }: Room, voices: Float32Array[][]) {
  const start = Date.now();
  const microphone = Float32Array.from(noise);
  const heard: { act: number; words: string }[] = [];
  let act = 0;
  let answers = 0;
  let state = "";
  let since = start;
  let userUntil = 0;
  let answersBefore = -1;
  // The app: it plays what it gets, and falls quiet when it is told to.
  let queue = Buffer.alloc(0);
  let isHeld = false;

  const conversation = new Conversation(
    {
      phone: {
        show: (next) => {
          state = next;
          since = Date.now();
        },
        play: (sound) => (queue = Buffer.concat([queue, sound])),
        hold: () => (isHeld = true),
        goOn: () => (isHeld = false),
        drop: () => {
          queue = Buffer.alloc(0);
          isHeld = false;
        },
        caption: () => {},
      },
      openEars,
      openMouth,
      think: async function* (said, _style, signal): AsyncGenerator<Thought> {
        await delay(500);
        if (signal.aborted) return;
        heard.push({ act: act - 1, words: String(said.filter(isWordsOfUser).at(-1)?.content) });
        const text = ANSWERS[answers % ANSWERS.length] ?? "";
        answers += 1;
        yield { type: "text", text };
        yield { type: "step", messages: [{ role: "assistant", content: text }], usage: {} as Extract<Thought, { type: "step" }>["usage"] };
        yield { type: "finished" };
      },
      isBusy: () => false,
      onChange: () => {},
      onOver: () => {},
      warn: (problem) => console.log(`  ${problem}`),
    },
    { speaker: "ishita_enhi_companion", isWoman: true, pace: 1 },
  );
  conversation.start();

  for (let block = 0; (block + 1) * BLOCK_MS < LONGEST_S * 1_000; block += 1) {
    await delay(Math.max(0, start + block * BLOCK_MS - Date.now()));
    const now = block * BLOCK_MS;
    const part = isHeld ? Buffer.alloc(0) : queue.subarray(0, (SPOKEN_RATE * 2 * BLOCK_MS) / 1_000);
    queue = isHeld ? queue : queue.subarray(part.length);
    const back = samplesOf(part);
    const at = Math.round(((now + ON_THE_WAY_MS) / 1_000) * RATE);
    // Three samples for the loudspeaker are two for the microphone. The voice is about 7,000 loud.
    for (let one = 0; echo > 0 && one < (back.length * 2) / 3; one += 1) microphone[at + one] = (microphone[at + one] ?? 0) + ((back[Math.floor(one * 1.5)] ?? 0) * echo) / 7_000;

    const next = ACTS[act];
    const isTheirTurn = next?.isMeanwhile ? state === "speaking" && Date.now() - since > 1_500 : state === "listening" && Date.now() - since > 500 && answers > answersBefore;
    if (next && isTheirTurn && now > userUntil) {
      let from = Math.round(((now + 80) / 1_000) * RATE);
      next.says.forEach((words, index) => {
        if (typeof words === "number") return (from += words * RATE);
        voices[act]?.[index]?.forEach((sample, one) => (microphone[from + one] = (microphone[from + one] ?? 0) + sample));
        return (from += voices[act]?.[index]?.length ?? 0);
      });
      userUntil = (from / RATE) * 1_000 + 1_000;
      // What must not stop Dolphin gets no answer either.
      answersBefore = next.heard ? answers : answers - 1;
      act += 1;
    }
    if (!next && now > userUntil + 3_000) break;
    const samples = Int16Array.from(microphone.subarray((now / 1_000) * RATE, ((now + BLOCK_MS) / 1_000) * RATE), (one) => Math.max(-32_768, Math.min(32_767, one)));
    conversation.hear(Buffer.from(samples.buffer));
  }
  conversation.close();
  return { heard, numbers: conversation.numbers() };
}

const wanted = process.argv[2] ?? "";
const voices = await Promise.all(
  ACTS.map(({ says, language = "hi-IN" }) =>
    Promise.all(says.map(async (words) => (typeof words === "number" ? new Float32Array() : scaled(await spoken(words, language, "rahul_hi_conversational"), USER)))),
  ),
);
const all = Object.entries(await rooms()).filter(([name]) => name.includes(wanted));
await Promise.all(
  all.map(async ([name, room]) => {
    const { heard, numbers } = await talkIn(room, voices);
    const lines = ACTS.map(({ says, heard: expected }, act) => {
      const words = heard.filter((one) => one.act === act).map((one) => one.words).join(" / ");
      return { isGood: expected ? expected.test(words) : words === "", line: `    ${says.join(" … ")}  ->  ${words || "-"}` };
    });
    const good = lines.filter(({ isGood }) => isGood).length;
    console.log(`${good} of ${ACTS.length}  ${name}  ${JSON.stringify(numbers)}\n${lines.map(({ isGood, line }) => `${isGood ? "  " : "! "}${line}`).join("\n")}`);
  }),
);
process.exit(0);
