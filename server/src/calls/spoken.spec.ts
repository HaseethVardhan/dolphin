import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isGoodbye, isHelpdesk, languageOf, lineFor, SentenceReader, toSpeech } from "./spoken.ts";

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
    // Hindi, as speech recognition now and then writes it.
    assert.equal(languageOf("کل مجھے دہلی جانا ہے"), "hi-IN");
  });
});

describe("isHelpdesk", () => {
  it("knows what no friend says", () => {
    for (const said of ["What else?", "What next?", "How can I help you today?", "Is there something I can help you with?", "और कुछ जानना है?", "Let me know if you need more."]) {
      assert.equal(isHelpdesk(said), true, said);
    }
    for (const said of ["What happened next was great.", "You want tea?", "Where'd you land?", "चाय पियोगे?"]) assert.equal(isHelpdesk(said), false, said);
  });

  it("lets real questions through, which the user has to answer", () => {
    for (const said of [
      "What do you want to tell her?",
      "What would you like me to write?",
      "What do you need from the shop?",
      "What did you like about it?",
      "What's next on your list is the dentist.",
      "उसको मदद चाहिए।",
    ]) {
      assert.equal(isHelpdesk(said), false, said);
    }
  });
});

describe("isGoodbye", () => {
  it("tells a goodbye from words about one", () => {
    for (const said of ["Okay bye, talk later!", "अच्छा ठीक है, अब call रखता हूँ, bye.", "चलो, बाय।", "Good night!"]) {
      assert.equal(isGoodbye(said), true, said);
    }
    for (const said of [
      "Should I say bye?",
      "Buy some milk.",
      "He left without saying goodbye to anyone at the office, and now they are all angry with him.",
      "Please take care of the hotel booking.",
      "Sure, I'll take care of it.",
      "Tell Rahul good night.",
      "Okay, I'll write: bye, Priya!",
      "Write that I'll see you at five.",
    ]) {
      assert.equal(isGoodbye(said), false, said);
    }
  });
});

describe("lineFor", () => {
  it("does not say the same twice in a row, when there is something else", () => {
    let before = "";
    for (let time = 0; time < 20; time += 1) {
      const line = lineFor("almostThere", "en-IN", before);
      assert.notEqual(line, before);
      before = line;
    }
    assert.equal(lineFor("onIt", "hi-IN", lineFor("onIt", "hi-IN")), lineFor("onIt", "hi-IN"));
  });
});
