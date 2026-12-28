/** Everything about the words that Dolphin says, and nothing about sound. What the user says is in `heard.ts`. */
import { NAMES_ON_A_CALL } from "../agent-core/index.ts";

const TOOL_NAMES = new RegExp(String.raw`[[(<*_\x60]*\b(?:${NAMES_ON_A_CALL.join("|")})\b[\])>*_\x60]*(?:\([^)]*\))?`, "gu");

const SHORT_FORMS = /(?:^|\s)(?:mr|mrs|ms|dr|prof|st|rs|no|vs|etc|approx|e\.g|i\.e|डॉ|श्री|रु)\.$/iu;
/** Then the voice has something to begin with while the rest of a long sentence is written. */
const LONG_ENOUGH_FOR_A_PAUSE = 60;

/** Takes the sentences out of a text that is still being written, as soon as each is whole. */
export class SentenceReader {
  private at = 0;

  /** `text` is all there is so far. `isWhole` takes the rest too, when no more will come. */
  read(text: string, isWhole = false): string[] {
    // It was written again from some earlier point. What was said is said.
    this.at = Math.min(this.at, text.length);
    const sentences: string[] = [];
    for (let end = this.endOfNext(text); end !== -1; end = this.endOfNext(text)) {
      sentences.push(text.slice(this.at, end));
      this.at = end;
    }
    if (isWhole) {
      sentences.push(text.slice(this.at));
      this.at = text.length;
    }
    return sentences.map((sentence) => sentence.trim()).filter(Boolean);
  }

  /** The next text is another one. */
  restart(): void {
    this.at = 0;
  }

  private endOfNext(text: string): number {
    // A mark at the very end may still turn out to be the middle of "3.5" or "...".
    for (const match of text.slice(this.at).matchAll(/[.!?।…]+["'”’)]*\s|\n+|[,;:—]\s/gu)) {
      const end = this.at + match.index + match[0].length;
      const sentence = text.slice(this.at, end).trim();
      if (/^[,;:—]/u.test(match[0]) && sentence.length < LONG_ENOUGH_FOR_A_PAUSE) continue;
      if (SHORT_FORMS.test(sentence)) continue;
      return end;
    }
    return -1;
  }
}

/** The model is told to write for the ear. This is for when it does not. */
export function toSpeech(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()\s]*\))*\)/gu, "$1")
    .replace(/https?:\/\/\S+/gu, "")
    .replace(TOOL_NAMES, "")
    .replace(/^\s*(?:#{1,6}|[-*•]|\d+[.)])\s+/gmu, "")
    .replace(/[*_`~|<>[\]{}]+/gu, " ")
    .replace(/\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|[\u{1F3FB}-\u{1F3FF}]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/** Sarvam's voice needs to know the language. The script tells it, because we write each in its own. */
const SCRIPTS: [RegExp, string][] = [
  [/\p{Script=Bengali}/u, "bn-IN"],
  [/\p{Script=Tamil}/u, "ta-IN"],
  [/\p{Script=Telugu}/u, "te-IN"],
  [/\p{Script=Gujarati}/u, "gu-IN"],
  [/\p{Script=Kannada}/u, "kn-IN"],
  [/\p{Script=Malayalam}/u, "ml-IN"],
  [/\p{Script=Gurmukhi}/u, "pa-IN"],
  [/\p{Script=Oriya}/u, "od-IN"],
  [/\p{Script=Devanagari}/u, "hi-IN"],
  // To the ear Urdu is Hindi, and speech recognition now and then writes Hindi in its letters.
  [/\p{Script=Arabic}/u, "hi-IN"],
];

/** Marathi has the letters of Hindi, but not these words. */
const MARATHI = /(?:^|[^\p{L}\p{M}])(?:आहे|आहेत|आहेस|नाही|मला|तुला|काय|आणि|झालं|झाले|कसं|कसा|पाहिजे|होतं)(?![\p{L}\p{M}])/u;

export function languageOf(text: string): string {
  if (MARATHI.test(text)) return "mr-IN";
  return SCRIPTS.find(([script]) => script.test(text))?.[1] ?? "en-IN";
}

/** What Dolphin says without asking the model. One of each is picked, because a person does not repeat themselves. */
const LINES = {
  hello: {
    "en-IN": ["Hey! What's up?", "Hey, you! How's it going?", "Hey! Good to hear you.", "Hi! How's your day been?", "Hey hey! What's happening?"],
  },
  oneSecond: {
    "hi-IN": ["एक second, देखने दो।", "हम्म, रुको ज़रा।", "अच्छा, एक second।"],
    "en-IN": ["Hang on, let me look.", "Hmm, one sec.", "Okay, give me a second."],
  },
  almostThere: {
    "hi-IN": ["बस, हो ही गया।", "थोड़ा सा और।"],
    "en-IN": ["Almost there.", "Still looking, one moment."],
  },
  onScreen: {
    "hi-IN": ["तुम्हारी screen पर है। एक बार देखकर approve कर दो।", "Screen पर देखो, सब ठीक हो तो approve दबा दो।"],
    "bn-IN": ["তোমার screen-এ আছে। একবার দেখে approve করে দাও।"],
    "ta-IN": ["உங்க screen-ல இருக்கு. பார்த்துட்டு approve பண்ணுங்க."],
    "te-IN": ["మీ screen మీద ఉంది. ఒకసారి చూసి approve చేయండి."],
    "mr-IN": ["तुझ्या screen वर आहे. एकदा बघून approve कर."],
    "gu-IN": ["તમારી screen પર છે. એક વાર જોઈને approve કરી દો."],
    "kn-IN": ["ನಿಮ್ಮ screen ಮೇಲೆ ಇದೆ. ಒಮ್ಮೆ ನೋಡಿ approve ಮಾಡಿ."],
    "ml-IN": ["നിങ്ങളുടെ screen-ൽ ഉണ്ട്. ഒന്ന് നോക്കി approve ചെയ്യൂ."],
    "pa-IN": ["ਤੁਹਾਡੀ screen ਤੇ ਹੈ। ਇੱਕ ਵਾਰ ਵੇਖ ਕੇ approve ਕਰ ਦਿਓ।"],
    "od-IN": ["ଆପଣଙ୍କ screen ରେ ଅଛି। ଥରେ ଦେଖି approve କରନ୍ତୁ।"],
    "en-IN": ["It's on your screen. Have a look, and tap approve.", "Have a look at your screen, and approve it if it's right."],
  },
  onIt: {
    "hi-IN": ["ठीक है, अभी हो जाएगा।"],
    "en-IN": ["Okay, on it."],
  },
  trouble: {
    "hi-IN": ["Sorry, line थोड़ी अटक गई। फिर से बोलो?"],
    "en-IN": ["Sorry, I lost you for a second. Say that again?"],
  },
  stillThere: { "hi-IN": ["Hello? सुन रहे हो?"], "en-IN": ["Hello? You still there?"] },
  goodbye: {
    "hi-IN": ["चलो, बाद में बात करते हैं। Bye!", "ठीक है, bye! ध्यान रखना।"],
    "en-IN": ["Alright, talk later. Bye!", "Okay, bye! Take care."],
  },
  almostOver: {
    "hi-IN": ["वैसे, हमारे पास बस एक minute बचा है।"],
    "en-IN": ["By the way, we've got about a minute left."],
  },
  newVoice: { "hi-IN": ["तो, अब कैसी लग रही है मेरी आवाज़?"], "en-IN": ["So, how do I sound now?"] },
};
export type Line = keyof typeof LINES;

/** `before` is what was said for this the last time. */
export function lineFor(line: Line, language: string, before?: string): string {
  const inLanguages: Record<string, string[]> = LINES[line];
  const all = inLanguages[language] ?? inLanguages["en-IN"] ?? [];
  const lines = all.length > 1 ? all.filter((one) => one !== before) : all;
  return lines[Math.floor(Math.random() * lines.length)] ?? "";
}

/**
 * What a helpdesk says to end its turn, and no friend does. "What do you want to tell her?" is a real question, so most
 * of these have to be the whole sentence.
 */
const HELPDESK = [
  /how (?:can|may) i (?:help|assist)|anything else|let me know if|(?:happy|here|glad) to (?:help|assist)|(?:can|could) (?:i )?help you|help with something/iu,
  /^(?:(?:so|and),? )?what (?:do you (?:need|want)|would you like|can i do for you)(?: (?:today|now|next|from me))?\s*\?$/iu,
  /^(?:(?:so|and),? )?what(?:'s| is)? (?:else|next)\s*\?$|^feel free|\b(?:need|want) (?:any |some |my )?help\b.*\?$/iu,
  /और कुछ (?:चाहिए|बताऊँ|बताऊं|जानना|पूछना|काम)|^(?:और )?(?:कुछ|क्या|कैसे) (?:मदद|help) (?:चाहिए|करूँ|करूं|कर सकता|कर सकती)/iu,
];

export function isHelpdesk(sentence: string): boolean {
  return HELPDESK.some((pattern) => pattern.test(sentence.trim()));
}

const GOODBYE =
  /(?<![\p{L}\p{M}])(?:bye|goodbye|good night|talk (?:to you )?(?:later|soon)|see you(?=(?:\s+(?:later|soon|tomorrow|then|around))?\s*[.!।]*$)|take care(?!\s+of)|बाय|अलविदा|फिर मिलते|बाद में बात)(?![\p{L}\p{M}])/iu;
/** Then it is a goodbye that somebody else should get: "Tell Rahul good night." */
const FOR_SOMEBODY_ELSE =
  /(?<![\p{L}\p{M}])(?:tell|say|saying|write|send|text|message|mail|remind|बोल|बोलो|बोलना|कह|कहो|लिख|लिखो|भेज|भेजो)(?![\p{L}\p{M}])/iu;
/** Longer than this, it is about something else as well. */
const LONGEST_GOODBYE = 14;

/** Whether this is a goodbye and nothing else. */
export function isGoodbye(said: string): boolean {
  return (
    GOODBYE.test(said) &&
    !FOR_SOMEBODY_ELSE.test(said) &&
    !/[?？]\s*$/.test(said) &&
    said.trim().split(/\s+/).length <= LONGEST_GOODBYE
  );
}
