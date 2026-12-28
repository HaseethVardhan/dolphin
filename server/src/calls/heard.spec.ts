import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  asksWhetherAnyoneIsThere,
  codeOf,
  endOfQuestion,
  isEcho,
  isFragment,
  isMoreThanListening,
  isSureToCutIn,
  isYes,
  languageToSpeak,
  patienceMs,
  wantsAMoment,
  withoutTaken,
} from "./heard.ts";

const all = (words: string) => words.split("|").map((word) => word.trim());

describe("isMoreThanListening", () => {
  it("knows a sign of listening in every language, and in the letters of words that are not final", () => {
    const signs = {
      "English and Hindi": "Hmm | hmmm | mm-hmm | haan haan | अच्छा, ठीक है। | Okay. | okayyy | Yes | haan ji | बिल्कुल | sahi baat hai | यस | राइट | ओ के | हम्म्म",
      thanks: "Okay, thanks. | Thank you! | great | perfect | got it | take your time | धन्यवाद | थैंक यू | I see",
      Tamil: "ஆமா | ஆமாம் | சரி | ஓகே | aama | seri",
      Telugu: "అవును | సరే | ఓకే | avunu",
      Bengali: "হ্যাঁ | আচ্ছা | ঠিক আছে",
      Marathi: "हो | बरं | बरोबर",
      Gujarati: "હા | સારું | બરાબર",
      Kannada: "ಹೌದು | ಸರಿ | howdu",
      Malayalam: "അതെ | ശരി",
      Punjabi: "ਹਾਂ ਜੀ | ਠੀਕ ਹੈ",
      Odia: "ହଁ | ଠିକ ଅଛି",
      Urdu: "ہاں | ٹھیک ہے",
      nothing: " | …",
    };
    for (const [language, words] of Object.entries(signs)) {
      for (const said of all(words)) assert.equal(isMoreThanListening(said), false, `${language}: ${said}`);
    }
  });

  it("tells them from something that is meant", () => {
    for (const said of all("रुको | haan lekin | wait | No. | ok stop | நிறுத்து | వద్దు | वो वाला | Hampta | 5 | yes tomorrow")) {
      assert.equal(isMoreThanListening(said), true, said);
    }
  });
});

describe("isYes", () => {
  it("tells yes from hmm, because only one of them answers a question", () => {
    for (const said of all("हाँ। | ji haan | Sure. | சரி | Okay | bilkul | হ্যাঁ | hmm okay")) assert.equal(isYes(said), true, said);
    for (const said of all("हम्म | अच्छा | wow | No. | Thank you. | yes but not today")) assert.equal(isYes(said), false, said);
  });
});

describe("isSureToCutIn", () => {
  it("needs three words, or one that says stop", () => {
    for (const said of all("the first one is | wait | नहीं | एक second रुको | mujhe kal subah | bas karo | வேண்டாம்")) assert.equal(isSureToCutIn(said), true, said);
    for (const said of all("the | यस | is it | okay okay okay | So. | good treks")) assert.equal(isSureToCutIn(said), false, said);
    assert.equal(isSureToCutIn("in Jaipur", 2), true);
  });
});

describe("isFragment", () => {
  it("knows what a car horn is now and then taken for", () => {
    for (const said of all("So. | O. | And. | um | और | the | So, um")) assert.equal(isFragment(said), true, said);
    for (const said of all("No. | Goa. | So what? | Oh no | 5")) assert.equal(isFragment(said), false, said);
  });
});

describe("asksWhetherAnyoneIsThere", () => {
  it("tells a hello that waits from a question", () => {
    for (const said of all("Hello? Hello? | हेलो? | Are you there? | सुन रहे हो? | Hey Dolphin?")) assert.equal(asksWhetherAnyoneIsThere(said), true, said);
    for (const said of all("Hello, what is the time? | hey stop | Is Priya there?")) assert.equal(asksWhetherAnyoneIsThere(said), false, said);
  });
});

describe("patienceMs", () => {
  const cases: [number, string, Parameters<typeof patienceMs>[1]?][] = [
    [0, "कल चलें?"],
    [0, "What is the time?"],
    [150, "I am tired."],
    [150, "मुझे कल सुबह दिल्ली जाना है।"],
    [150, "समझाओ, थोड़ा detail में।"],
    [150, "I think so."],
    [150, "Do that."],
    [150, "It costs 500."],
    [150, "My number is 9840950950."],
    [600, "मुझे Pune जाना है"],
    // Speech recognition puts a full stop behind each piece, but there is no verb yet.
    [600, "मुझे कल सुबह।"],
    [1_300, "मुझे जाना है और"],
    [1_300, "Book it because..."],
    [1_300, "I want to go to the"],
    [1_300, "मुझे Pune में"],
    [1_300, "Remind me tomorrow at"],
    [1_300, "ஆமா பண்ணு ஆனா"],
    [1_300, "నాకు ఇష్టం కానీ"],
    [1_300, "My number is 98409"],
    [1_300, "98409 50"],
    [1_300, "ashish at"],
    [1_300, "It is A S H."],
    // All there is to say when Dolphin has asked when, or whether.
    [350, "कल सुबह।", { wasAsked: true }],
    [350, "WhatsApp पर।", { wasAsked: true }],
    [100, "हाँ।", { wasAsked: true }],
    [450, "I am tired.", { extraMs: 300 }],
    [0, "What is the time?", { extraMs: 300 }],
  ];
  for (const [ms, said, asked] of cases) {
    it(`is ${ms} after ${JSON.stringify(said)}${asked ? ` with ${JSON.stringify(asked)}` : ""}`, () => assert.equal(patienceMs(said, asked), ms));
  }
});

describe("wantsAMoment", () => {
  it("knows that they want no answer yet", () => {
    for (const said of all("Wait. | एक second रुको। | Hold on. | Let me think. | एक minute। | ruko | Give me a second.")) assert.equal(wantsAMoment(said), true, said);
    for (const said of all("Wait, what was the second one? | Let me know. | In a minute it starts.")) assert.equal(wantsAMoment(said), false, said);
  });
});

describe("endOfQuestion", () => {
  it("finds a question that is not the last sentence, but not one from before that", () => {
    const said = "Should I set it for six? Just say yes.";
    assert.equal(said.slice(0, endOfQuestion(said)), "Should I set it for six?");
    assert.equal(endOfQuestion("Is it? Well. It is. Done."), -1);
    assert.equal(endOfQuestion("Done."), -1);
  });
});

describe("isEcho", () => {
  const played = "There are three good treks near Manali. The first one is Hampta Pass, and it";

  it("knows the voice of Dolphin from the loudspeaker, also when some of it is misheard or in other letters", () => {
    for (const said of all("good treks near Manali | three good tricks near Manali | गुड ट्रेक्स नियर मनाली | first one is Hampta")) assert.equal(isEcho(said, played), true, said);
    assert.equal(isEcho("मुझे कल सुबह दिल्ली जाना है", "Theek hai, mujhe kal subah Dilli jaana hai na"), true);
    assert.equal(isEcho("Hi, how's your day been?", "Hi! How's your day been?"), true);
    assert.equal(isEcho("Theek hai, phir nahi karte.", "ठीक है, फिर नहीं करते। वैसे एक और बात,"), true);
    for (const said of all("Dekho. | Phir nahi | Theek hai")) assert.equal(isEcho(said, "ठीक है, फिर नहीं करते। देखो, तीन options हैं।"), true, said);
  });

  it("does not take the user for it", () => {
    for (const said of all("which one is cheap | Goa | three good treks near Manali stop | what about Kasol | first one please book it | ruko")) assert.equal(isEcho(said, played), false, said);
    assert.equal(isEcho("near Manali tomorrow morning", ""), false);
  });
});

describe("withoutTaken", () => {
  const taken = "find me a hotel in Goa";

  it("takes nothing twice", () => {
    assert.equal(withoutTaken("Find me a hotel in Goa.", taken), "");
    assert.equal(withoutTaken("Find me a hotel in Goa for two.", taken), "for two.");
    // The final words are in other letters than those that were taken.
    assert.equal(withoutTaken("मुझे कल सुबह दिल्ली जाना है।", "Mujhe kal subah"), "दिल्ली जाना है।");
  });

  it("leaves other words alone", () => {
    assert.equal(withoutTaken("And a car.", taken), "And a car.");
    assert.equal(withoutTaken("What is the time?", ""), "What is the time?");
  });
});

describe("languageToSpeak", () => {
  const hindi = "मुझे कल दिल्ली जाना है।";
  const cases: [string, string[]][] = [
    ["English", []],
    ["English", ["Hey, what's up?"]],
    ["Hindi", ["Hey, what's up?", "यार, आज बहुत काम था।"]],
    ["Hindi", ["Kya kar rahe ho bhai tum?"]],
    ["Hindi", ["यार, आज बहुत काम था।", "Okay."]],
    ["English", ["यार, आज बहुत काम था।", "So what should I cook tonight?"]],
    ["English", ["भाई, मुझे English में बात करनी है।", "ठीक है, बताओ।"]],
    ["Hindi", ["Speak English.", "अब Hindi में बोलो।"]],
    ["Hindi", ["Talk to me in English.", "हिंदी में बात करो।"]],
    ["Tamil", ["நாளைக்கு மழை வருமா?"]],
    ["Marathi", ["मला भूक लागली आहे."]],
    ["Tamil", ["Can you talk to me in Tamil?"]],
    ["Bengali", [hindi, "Bangla, please."]],
    // Only mentioned.
    ["English", ["How do you say thank you in Hindi?", "And the time?"]],
    ["Hindi", ["I want to talk about my English exam", hindi]],
    // A short answer is the same in both.
    ...["No.", "WhatsApp.", "7 PM.", "Hello?", "Thank you.", "9840950950"].map((said): [string, string[]] => ["Hindi", [hindi, said]]),
    ["English", ["What is the plan?", "हाँ।"]],
    ["Hindi", ["What is the plan for today?", "کل مجھے دہلی جانا ہے"]],
  ];
  for (const [language, said] of cases) {
    it(`is ${language} after ${JSON.stringify(said)}`, () => assert.equal(languageToSpeak(said), language));
  }

  it("has a voice for each", () => {
    assert.deepEqual(["Hindi", "Tamil", "English", "Klingon"].map(codeOf), ["hi-IN", "ta-IN", "en-IN", "en-IN"]);
  });
});
