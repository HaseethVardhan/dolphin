import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isGoodbye, isHelpdesk, isMoreThanListening, languageOf, languageToSpeak, patienceMs, SentenceReader, toSpeech } from "./spoken.ts";

/** The sentences of a text that comes in one letter at a time, and how much was there when each was found. */
function readSlowly(text: string): string[] {
  const reader = new SentenceReader();
  const sentences: string[] = [];
  for (let end = 1; end <= text.length; end += 1) sentences.push(...reader.read(text.slice(0, end)));
  return [...sentences, ...reader.read(text, true)];
}

describe("SentenceReader", () => {
  it("takes each sentence as soon as it is whole, and none twice", () => {
    assert.deepEqual(readSlowly("Oh nice! It is sunny. Want to go?"), ["Oh nice!", "It is sunny.", "Want to go?"]);
    assert.deepEqual(readSlowly("ठीक है। कल चलते हैं।"), ["ठीक है।", "कल चलते हैं।"]);
  });

  it("does not stop inside a number or after a short form", () => {
    assert.deepEqual(readSlowly("It costs Rs. 3.5 lakh with Dr. Rao. Fine."), ["It costs Rs. 3.5 lakh with Dr. Rao.", "Fine."]);
  });

  it("begins with the start of a long sentence", () => {
    const [first] = readSlowly("When a very big star has used up all of its fuel after millions of years, it falls into itself.");
    assert.equal(first, "When a very big star has used up all of its fuel after millions of years,");
  });

  it("goes on when the text is written again from an earlier point", () => {
    const reader = new SentenceReader();
    assert.deepEqual(reader.read("One. Two. Thr"), ["One.", "Two."]);
    assert.deepEqual(reader.read("One. Two."), []);
    assert.deepEqual(reader.read("One. Two. Three.", true), ["Three."]);
  });
});

describe("toSpeech", () => {
  it("leaves out what nobody can hear", () => {
    assert.equal(toSpeech("- **Lohagad** is easy [bbc.com](https://bbc.com/a_(b)) 🎉"), "Lohagad is easy bbc.com");
    assert.equal(toSpeech("See https://example.com/x?y=1 now"), "See now");
    assert.equal(toSpeech("## Plan\n1. Go"), "Plan Go");
    assert.equal(toSpeech("31°C, 5% और ₹2,000"), "31°C, 5% और ₹2,000");
  });
});

describe("languageOf", () => {
  it("goes by the script, also in a mix", () => {
    assert.equal(languageOf("कल का plan ready है"), "hi-IN");
    assert.equal(languageOf("நாளைக்கு meeting"), "ta-IN");
    assert.equal(languageOf("See you at 5!"), "en-IN");
  });
});

describe("languageToSpeak", () => {
  const cases: [string, string[]][] = [
    ["English", []],
    ["English", ["Hey, what's up?"]],
    ["Hindi", ["Hey, what's up?", "यार, आज बहुत काम था।"]],
    ["Hindi", ["Kya kar rahe ho bhai tum?"]],
    ["Hindi", ["यार, आज बहुत काम था।", "Okay."]],
    ["English", ["यार, आज बहुत काम था।", "So what should I cook tonight?"]],
    ["English", ["भाई, मुझे English में बात करनी है।", "ठीक है, बताओ।"]],
    ["Hindi", ["Speak English.", "अब Hindi में बोलो।"]],
    ["Tamil", ["நாளைக்கு மழை வருமா?"]],
    ["Marathi", ["मला भूक लागली आहे."]],
  ];
  for (const [language, said] of cases) {
    it(`is ${language} after ${JSON.stringify(said)}`, () => assert.equal(languageToSpeak(said), language));
  }
});

describe("isHelpdesk", () => {
  it("knows what no friend says", () => {
    for (const said of ["What else?", "What next?", "How can I help you today?", "Is there something I can help you with?", "और कुछ जानना है?", "Let me know if you need more."]) {
      assert.equal(isHelpdesk(said), true, said);
    }
    for (const said of ["What happened next was great.", "You want tea?", "Where'd you land?", "चाय पियोगे?"]) assert.equal(isHelpdesk(said), false, said);
  });
});

describe("isMoreThanListening", () => {
  it("tells a sign of listening from something that is meant", () => {
    for (const said of ["Hmm", "haan haan", "अच्छा, ठीक है।", "Okay.", "", "…"]) assert.equal(isMoreThanListening(said), false, said);
    for (const said of ["रुको", "haan lekin", "wait", "No.", "ok stop"]) assert.equal(isMoreThanListening(said), true, said);
  });
});

describe("isGoodbye", () => {
  it("tells a goodbye from words about one", () => {
    for (const said of ["Okay bye, talk later!", "अच्छा ठीक है, अब call रखता हूँ, bye.", "चलो, बाय।", "Good night!"]) {
      assert.equal(isGoodbye(said), true, said);
    }
    for (const said of ["Should I say bye?", "Buy some milk.", "He left without saying goodbye to anyone at the office, and now they are all angry with him."]) {
      assert.equal(isGoodbye(said), false, said);
    }
  });
});

describe("patienceMs", () => {
  it("waits longer the less finished the words sound", () => {
    const [question, sentence, open, unfinished] = ["कल चलें?", "I am tired.", "मुझे Pune जाना है", "मुझे जाना है और"].map(patienceMs);
    assert.ok(question! < sentence! && sentence! < open! && open! < unfinished!);
    for (const said of ["Book it because...", "I want to go to the", "मुझे Pune में"]) assert.equal(patienceMs(said), unfinished, said);
    assert.equal(patienceMs("समझाओ, थोड़ा detail में।"), sentence);
  });
});
