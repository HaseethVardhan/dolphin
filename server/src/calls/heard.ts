/**
 * Everything about what the user says on a call: whether it asks for something, whether it is over, and in which
 * language it is. Speech recognition writes the same words in Latin letters while they are being said and in their own
 * letters once they are final, so every list here has both, and words are compared by how they sound.
 */
import { languageOf } from "./spoken.ts";

/** After these a person goes on, whatever mark the speech recognition puts behind them. */
const UNFINISHED =
  /(?:^|[\s,])(?:and|but|or|because|if|um+|uh+|aur|lekin|magar|kyunki|kyonki|agar|matlab|और|लेकिन|मगर|या|क्योंकि|अगर|मतलब|कि|आणि|पण|कारण|जर|மற்றும்|ஆனா|ஆனால்|ஏன்னா|మరియు|కానీ|ఎందుకంటే|আর|এবং|কিন্তু|কারণ|যদি|અને|પણ|કારણ|જો|ಮತ್ತು|ಆದರೆ|ಆದ್ರೆ|പക്ഷേ|പക്ഷെ|കാരണം|ਅਤੇ|ਪਰ|ਕਿਉਂਕਿ|ଏବଂ|କିନ୍ତୁ)[,.…।]*$/iu;
/** Only without a full stop: "थोड़ा detail में।", "I think so." and "Do that." are whole. */
const UNFINISHED_WITHOUT_A_STOP =
  /(?:^|[\s,])(?:the|a|an|to|with|of|for|like|at|in|on|from|by|my|your|is|are|so|then|that|which|call|ki|ka|ke|ko|se|mein|par|toh|का|की|के|को|से|में|पर|तो|एक|मेरा|मेरी|मेरे|ஒரு|ఒక|একটা|એક|एका|ಒಂದು|ഒരു|ਇੱਕ|ଗୋଟିଏ)[,…]*$/iu;
const ENDS_A_SENTENCE = /[.!।۔…]["'”’)]*$/u;
const ENDS_A_QUESTION = /[?？؟]["'”’)]*$/u;
/**
 * A sentence in Hindi or Marathi has a verb. "मुझे कल सुबह।" is only the beginning of one, though the speech recognition
 * puts a full stop behind each piece.
 */
const HAS_A_VERB =
  /(?<![\p{L}\p{M}])(?:है|हैं|हूँ|हूं|हो|था|थी|थे|थीं|दो|लो|दे|दी|ले|कर|करना|करनी|चाहिए|नहीं|मत|बस|गया|गई|गए|आहे|आहेत|आहेस|नाही|होतं|सांग|बघ|हवं|हवा|पाहिजे|\p{L}[\p{L}\p{M}]*(?:ूँगा|ूंगा|ूँगी|ूंगी|ेगा|ेगी|ेंगे|ोगे|ोगी|ाओ|ाइए|िए|िये|ो|ाना|ाया|ाई|ाए))(?![\p{L}\p{M}])/u;
/** An address or a word that is spelled comes in pieces. */
const SPELLS = /(?:(?:^|\s)\p{L}(?:[\s-]\p{L})+|@|(?:^|\s)(?:at|dot|एट|डॉट))[,.]?$/iu;
/** A phone number in India. With as many digits as that nothing more comes. */
const ALL_DIGITS = 10;
const WAIT_FOR_ME =
  /^(?:(?:just |please |ज़रा |जरा |एक |ek )?(?:wait|hold on|hang on|one (?:second|sec|minute|moment)|(?:a|give me a) (?:second|sec|minute|moment)|let me (?:think|see|check)|रुको|रुकिए|ठहरो|ruko|second|sec|minute|सेकंड|मिनट|सोचने दो|देखने दो)(?: रुको| रुकिए| ruko)?[\s,.!।]*)+$/iu;
/** Nothing but the beginning of a sentence. A car horn is now and then taken for one of these. */
const FRAGMENT = /^(?:(?:so|and|but|or|the|a|o|oh|um+|uh+|aur|to|toh|और|तो|या|मगर|लेकिन|आणि|पण)[\s,.…।]*)+$/iu;

const LONGEST_PATIENCE_MS = 1_300;
const SHORT_ANSWER = 4;

export interface Asked {
  /** The last words of Dolphin were a question, so that a few words are a whole answer. */
  wasAsked?: boolean;
  /** What this user needs on top, because they have gone on after a pause before. */
  extraMs?: number;
}

/** How much longer to wait once the user is quiet and their words are there. */
export function patienceMs(said: string, { wasAsked = false, extraMs = 0 }: Asked = {}): number {
  const text = said.trim();
  if (UNFINISHED.test(text) || UNFINISHED_WITHOUT_A_STOP.test(text) || /[,:…-]$/u.test(text)) return LONGEST_PATIENCE_MS + extraMs;
  if (isDictating(text)) return LONGEST_PATIENCE_MS + extraMs;
  if (ENDS_A_QUESTION.test(text)) return 0;
  // "कल सुबह।" is all there is to say when Dolphin has asked when.
  if (wasAsked && wordsOf(text).length <= SHORT_ANSWER) return isYes(text) ? 100 : 350;
  const isPiece = /\p{Script=Devanagari}/u.test(text) && !HAS_A_VERB.test(text);
  return (ENDS_A_SENTENCE.test(text) && !isPiece ? 150 : 600) + extraMs;
}

/** A number or an address, of which there may be more. "It costs 500." is whole. */
function isDictating(text: string): boolean {
  if (SPELLS.test(text)) return true;
  const digits = /(?:\d[\s,-]?)+[.]?$/u.exec(text)?.[0].replace(/\D/gu, "").length ?? 0;
  return digits >= 5 && digits < ALL_DIGITS;
}

/** They want a moment, and no answer. */
export function wantsAMoment(said: string): boolean {
  return WAIT_FOR_ME.test(said.trim());
}

/** Not worth an answer by itself, whether something follows or not. */
export function isFragment(said: string): boolean {
  return FRAGMENT.test(said.trim());
}

/** Yes, in the languages that people speak with Dolphin. It is an answer when there was a question. */
const YES = `haan han haa ha haanji ji yes yeah yep yup ya ok okay okey sure right theek thik hai sahi fine alright bilkul
  aama aamaa seri sari avunu sare hyan thik ache ho hoy barobar barabar saru howdu haudu aytu athe shari sheri
  हाँ हां हा जी ठीक है सही ओके यस येस या श्योर राइट फाइन बिल्कुल बिलकुल हो होय बरं बरोबर
  ஆமா ஆமாம் ஆம் சரி சரிங்க ஓகே అవును సరే ఓకే అలాగే হ্যাঁ হাঁ ঠিক আছে ওকে હા સારું બરાબર ઓકે ઠીક છે
  ಹೌದು ಸರಿ ಓಕೆ ಆಯ್ತು അതെ ശരി ഓക്കേ ഓക്കെ ਹਾਂ ਜੀ ਠੀਕ ਹੈ ਓਕੇ ହଁ ଠିକ ଅଛି ହଉ ہاں جی ٹھیک ہے`;
/** What people say while they listen. It answers nothing. */
const MURMUR = `hm uh huh uhhuh um oh ah aha achha accha acha wow nice cool great good perfect thanks thankyou welcome chalo
  चलो हम हम्म उम उम्म हूँ हूं हं अच्छा ओह आह अरे वाह बढ़िया कूल नाइस ग्रेट गुड परफेक्ट थैंक्स थैंक्यू धन्यवाद शुक्रिया
  ம் ம்ம் ஓ நன்றி ఆ హా ఊ హూ হুম হুঁ আচ্ছা ધન્યવાદ હં ಹಾ ಹೂಂ ആ ഉം ਅੱਛਾ ਹੂੰ ଆଚ୍ଛା اچھا`;
const PHRASES =
  /(?<![\p{L}\p{M}])(?:thank you(?: so much| very much)?|got it|i see|go on|no problem|take your time|of course|sounds good|थैंक यू|समझ (?:गया|गई|गयी)|samajh (?:gaya|gayi)|सही बात(?: है)?|sahi baat(?: hai)?|ओ के)(?![\p{L}\p{M}])/giu;

const setOf = (words: string) => new Set(words.split(/\s+/u).map(shapeOf));
const AGREES = setOf(YES);
const LISTENING = new Set([...AGREES, ...setOf(MURMUR)]);

/** "hmmm" and "mm-hmm" are one sound, and so are "okay" and "okayyy". */
function shapeOf(word: string): string {
  return word
    .replace(/(.)\1+/gu, "$1")
    .replace(/^(?:h?m)+$/u, "hm")
    .replace(/^[हउ]?(?:म्?)+$/u, "हम्म");
}

export function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

/** The words that are more than a sign that the user is listening. */
function meaningOf(said: string): string[] {
  return wordsOf(said.replace(PHRASES, " ")).filter((word) => !LISTENING.has(shapeOf(word)));
}

/** Whether the words ask for something, or are only a sign that the user is listening. */
export function isMoreThanListening(said: string): boolean {
  return meaningOf(said).length > 0;
}

/** "Yes" in any language, and nothing else. "Hmm" is not. */
export function isYes(said: string): boolean {
  return !isMoreThanListening(said) && wordsOf(said).some((word) => AGREES.has(shapeOf(word)));
}

const STOPS =
  /(?<![\p{L}\p{M}])(?:stop|wait|no|nope|cancel|hold on|enough|listen|ruko|rukiye|bas|nahi|nahin|mat|chup|sun[io]?|nako|thamb|vendam|venda|vaddu|beda|thamo|रुको|रुकिए|बस|नहीं|मत|चुप|सुनो|स्टॉप|वेट|नो|नको|थांब|நிறுத்து|வேண்டாம்|ఆపు|వద్దు|থামো|না|બસ|ના|ಬೇಡ|ನಿಲ್ಲಿಸು|വേണ്ട|നിർത്തൂ|ਬਸ|ਨਹੀਂ|ରୁହ|ନା)(?![\p{L}\p{M}])/iu;

/**
 * Whether words that are not final yet are enough to end what Dolphin says: one that says stop, or `enough` others. They
 * are rough, and can turn out to be nothing. Until they are final Dolphin is only quiet, which sounds the same to the
 * user, and can go on.
 */
export function isSureToCutIn(said: string, enough = 3): boolean {
  return STOPS.test(said) || meaningOf(said).length >= enough;
}

const IS_ANYONE_THERE =
  /^(?:(?:hello|hallo|helo|hey|dolphin|हेलो|हैलो|हलो|डॉल्फिन|are you (?:there|listening)|you there|can you hear me|anybody there|सुन रहे हो|सुन रही हो|sun rahe ho|sun rahi ho|आवाज़ आ रही है)[\s,.?!।]*)+$/iu;

/** They only want to know whether someone is there, and still want the answer that they are waiting for. */
export function asksWhetherAnyoneIsThere(said: string): boolean {
  return IS_ANYONE_THERE.test(said.trim());
}

/** Where the last question ends, when it is in one of the last two sentences, as in "Shall I? Just say yes." Otherwise -1. */
export function endOfQuestion(said: string): number {
  const sentences = said.match(/[^.!?।…]+[.!?।…]*["'”’)]*\s*/gu) ?? [];
  const last = sentences.slice(-2).join("");
  const at = last.lastIndexOf("?");
  return at === -1 ? -1 : said.length - last.length + at + 1;
}

/**
 * The consonants of Devanagari, by where they stand in its block. The other scripts of India have theirs at the same
 * places of their own blocks, so this one table reads all of them.
 */
const CONSONANTS: Record<number, string> = {
  0x15: "k", 0x16: "k", 0x17: "g", 0x18: "g", 0x19: "n", 0x1a: "c", 0x1b: "c", 0x1c: "j", 0x1d: "j", 0x1e: "n",
  0x1f: "t", 0x20: "t", 0x21: "d", 0x22: "d", 0x23: "n", 0x24: "t", 0x25: "t", 0x26: "d", 0x27: "d", 0x28: "n",
  0x29: "n", 0x2a: "p", 0x2b: "f", 0x2c: "b", 0x2d: "b", 0x2e: "m", 0x30: "r", 0x31: "r", 0x32: "l", 0x33: "l",
  0x34: "l", 0x36: "s", 0x37: "s", 0x38: "s", 0x58: "k", 0x5b: "j", 0x5c: "d", 0x5e: "f",
};
const FIRST_OF_INDIA = 0x0900;
const LAST_OF_INDIA = 0x0d7f;
const LETTERS_IN_A_BLOCK = 0x80;

/**
 * How a word sounds, by its consonants: "mujhe" and "मुझे" are both "mj". Vowels, h, y and w are written in too many
 * ways. Digits stand for themselves.
 */
function soundOf(word: string): string {
  let sound = "";
  for (const letter of word.normalize("NFKC").toLowerCase()) {
    const code = letter.codePointAt(0) ?? 0;
    if (code >= FIRST_OF_INDIA && code <= LAST_OF_INDIA) sound += CONSONANTS[(code - FIRST_OF_INDIA) % LETTERS_IN_A_BLOCK] ?? "";
    else sound += letter;
  }
  return sound
    .replace(/ph/gu, "f")
    .replace(/[qx]/gu, "k")
    .replace(/z/gu, "j")
    .replace(/v/gu, "b")
    .replace(/[^bcdfgjklmnprst\d]/gu, "")
    .replace(/(.)\1+/gu, "$1");
}

/** An echo is what has just been played. */
const ECHO_WORDS = 25;
/** With fewer consonants than this anything can sound like anything, so then all of them have to be right. */
const ENOUGH_SOUND = 4;

/**
 * Whether Dolphin hears its own voice from the loudspeaker: what was heard sounds like a part of what it has just said,
 * up to a quarter of it. Not when there is a word in it that stops Dolphin, and that Dolphin has not said.
 */
export function isEcho(heard: string, played: string): boolean {
  const said = wordsOf(played).slice(-ECHO_WORDS).map(soundOf);
  const sounds = wordsOf(heard).map(soundOf);
  const sound = sounds.join("");
  if (sound.length < 2 || wordsOf(heard).some((word) => STOPS.test(word) && !said.includes(soundOf(word)))) return false;
  if (sound.length < ENOUGH_SOUND) return ` ${said.join(" ")} `.includes(` ${sounds.join(" ")} `);
  return mistakesIn(sound, said.join("")) <= sound.length / 4;
}

/** How much has to be changed in `part` to find it somewhere in `whole`. */
function mistakesIn(part: string, whole: string): number {
  // It may begin anywhere, so nothing is counted for what comes before it, or after it.
  let row = Array.from({ length: whole.length + 1 }, () => 0);
  for (let i = 1; i <= part.length; i += 1) row = nextRow(row, i, part[i - 1] ?? "", whole);
  return Math.min(...row);
}

/**
 * Leaves out what was taken from the same words before they were final, or a turn that was answered early would be
 * asked again once its end is there.
 */
export function withoutTaken(text: string, taken: string): string {
  const before = wordsOf(taken).map(soundOf).join("");
  if (!before) return text;
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
  let sound = "";
  let end = 0;
  // As many words as sound like what was taken. Numbers and names can be written with more or fewer of them.
  while (end < words.length && sound.length < before.length) {
    sound += soundOf(words[end]?.[0] ?? "");
    end += 1;
  }
  if (likeness(sound, before) < 0.6) return text;
  return end >= words.length ? "" : text.slice(words[end]?.index);
}

/** From 0 to 1, by how much has to be changed to get from one to the other. */
function likeness(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, at) => at);
  for (let i = 1; i <= a.length; i += 1) row = nextRow(row, i, a[i - 1] ?? "", b);
  return 1 - (row[b.length] ?? 0) / Math.max(a.length, b.length, 1);
}

/** The next line of the table for the distance between two texts, for one more letter of the first. */
function nextRow(row: number[], first: number, letter: string, other: string): number[] {
  const next = [first];
  for (let at = 1; at <= other.length; at += 1) {
    const isSame = other[at - 1] === letter;
    next.push(Math.min((row[at] ?? 0) + 1, (next[at - 1] ?? 0) + 1, (row[at - 1] ?? 0) + (isSame ? 0 : 1)));
  }
  return next;
}

/** Hindi words in English letters, which speech recognition now and then writes. None of them is English. */
const ROMANIZED_HINDI = new Set(
  `kya hai hain hoon hu ho tum tumhe mujhe mera meri mere tera teri tumhara bhai yaar nahi nahin kaise kaisa kaisi kyun kyon
  kab kahan kaun aaj kal abhi accha acha theek thik kar karo karna karke raha rahe rahi gaya gayi batao bata bolo bol dekho
  dekh chalo chal wala wali aur lekin matlab bahut thoda sab kuch koi mein hum aap apna apne diya liya chahiye sakta sakte
  sakti haan subah shaam raat jaana jana jao aao lena dena liye ghar kaam paisa woh yeh uska uski iska iski kisi kuchh itna
  kitna kitne zyada hoga hogi tha thi`.split(/\s+/u),
);
const LANGUAGE_NAMES: Record<string, string> = {
  "bn-IN": "Bengali",
  "ta-IN": "Tamil",
  "te-IN": "Telugu",
  "gu-IN": "Gujarati",
  "kn-IN": "Kannada",
  "ml-IN": "Malayalam",
  "pa-IN": "Punjabi",
  "od-IN": "Odia",
  "mr-IN": "Marathi",
  "hi-IN": "Hindi",
};
/** Fewer than this say nothing about the language: "No.", "WhatsApp." and "7 PM." are just as good an answer in Hindi. */
const ENOUGH_ENGLISH = 3;

/** The language of some words, or null when they are too few to tell. */
function languageSpoken(said: string): string | null {
  const words = meaningOf(said).filter((word) => !/^\d+$/u.test(word));
  const byScript = LANGUAGE_NAMES[languageOf(said)];
  if (byScript) return words.length > 0 ? byScript : null;
  const all = wordsOf(said);
  const hindi = all.filter((word) => ROMANIZED_HINDI.has(word)).length;
  if (hindi >= 2 && hindi >= all.length * 0.3) return "Hindi";
  return words.length >= ENOUGH_ENGLISH && hindi < words.length ? "English" : null;
}

const NAMES = "english|hindi|tamil|telugu|bengali|bangla|marathi|gujarati|kannada|malayalam|punjabi|odia";
/** "What is that in Hindi?" asks for a word, and not for another language. */
const ASKS_FOR = [
  new RegExp(String.raw`\bspeak(?: in)?\s+(${NAMES})\b`, "iu"),
  new RegExp(String.raw`\b(?:speak|talk|answer|reply|switch|continue)\b[^.?!]{0,20}?\b(?:in|to)\s+(${NAMES})\b`, "iu"),
  new RegExp(String.raw`^\s*(?:in\s+)?(${NAMES})(?:,?\s*please)?[.!]?\s*$`, "iu"),
  new RegExp(String.raw`\b(${NAMES})\s*(?:में|mein|me|m)\s*(?:बात|बोल|जवाब|baat|bol|jawab)`, "iu"),
  /(हिंदी|हिन्दी|इंग्लिश|अंग्रेज़ी|अंग्रेजी)\s*में\s*(?:बात|बोल|जवाब)/iu,
];
const OTHER_NAMES: Record<string, string> = {
  bangla: "Bengali",
  हिंदी: "Hindi",
  हिन्दी: "Hindi",
  इंग्लिश: "English",
  अंग्रेज़ी: "English",
  अंग्रेजी: "English",
};

function languageAskedFor(said: string): string | null {
  const name = ASKS_FOR.map((pattern) => pattern.exec(said)?.[1]).find(Boolean)?.toLowerCase();
  if (!name) return null;
  return OTHER_NAMES[name] ?? name.charAt(0).toUpperCase() + name.slice(1);
}

/** As the voice knows it, for a language as the model knows it. */
export function codeOf(language: string): string {
  return Object.entries(LANGUAGE_NAMES).find(([, name]) => name === language)?.[0] ?? "en-IN";
}

/**
 * The language to answer in: the one the user has asked for, or else the one they spoke last. A call starts in English.
 * `said` is what the user said, oldest first.
 */
export function languageToSpeak(said: string[]): string {
  const latest = [...said].reverse();
  for (const find of [languageAskedFor, languageSpoken]) {
    for (const words of latest) {
      const language = find(words);
      if (language) return language;
    }
  }
  return "English";
}
