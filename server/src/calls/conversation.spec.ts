import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import type { ModelMessage } from "ai";

import type { AgentEvent, SpeakingStyle } from "../agent-core/index.ts";
import { Conversation, type EndReason, type Thought } from "./conversation.ts";
import type { Heard } from "./sarvam.ts";

/** One second of sound for each sentence, in the format of the voice. */
const SECOND = Buffer.alloc(48_000);
const usage = {} as Extract<AgentEvent, { type: "step" }>["usage"];

const VOICE = { speaker: "shubh", isWoman: false, pace: 1 };

/**
 * The voice and the ears of Sarvam, the model and the app, all played by the test. Dolphin begins with the
 * first of its replies, unless `said` is empty, because then it says hello.
 */
function call({ replies = [] as Thought[][], isBusy = false, said = [{ role: "user", content: "Hi" }], sound = SECOND, toolMs = 0, modelMs = 0, voiceMs = 10 }: { replies?: Thought[][]; isBusy?: boolean; said?: ModelMessage[]; sound?: Buffer; toolMs?: number; modelMs?: number; voiceMs?: number } = {}) {
  const log: string[] = [];
  const asked: ModelMessage[][] = [];
  const styles: SpeakingStyle[] = [];
  const speakers: string[] = [];
  const ends: EndReason[] = [];
  let voices = 0;
  /** A line that is open, but says nothing. */
  let isDumb = false;
  let hear = (_heard: Heard) => {};
  let loseEars = () => {};
  /** How much sound each line to the ears has got. */
  const heardBytes: number[] = [];
  let loseVoice = () => {};
  const conversation = new Conversation(
    {
      phone: {
        show: (state) => log.push(state),
        play: () => log.push("sound"),
        hold: () => log.push("hold"),
        goOn: () => log.push("goOn"),
        drop: () => log.push("drop"),
        caption: () => {},
      },
      openEars: (onHeard, onLost) => {
        hear = onHeard;
        loseEars = () => onLost("test");
        const line = heardBytes.push(0) - 1;
        return {
          hear: (sound) => (heardBytes[line] = (heardBytes[line] ?? 0) + sound.length),
          endWords: () => log.push("end of words"),
          close: () => {},
        };
      },
      openMouth: ({ speaker }, onSound, onSaid, onLost) => {
        voices += 1;
        speakers.push(speaker);
        let isOpen = true;
        loseVoice = () => {
          isOpen = false;
          onLost("test");
        };
        return {
          say: (text) => {
            log.push(`says ${text}`);
            // It takes a moment, as the real one does.
            setTimeout(() => {
              if (!isOpen || isDumb) return;
              onSound(sound);
              onSaid();
            }, voiceMs);
          },
          close: () => (isOpen = false),
        };
      },
      think: async function* (history, style) {
        asked.push(history);
        styles.push(style);
        const reply = replies.shift() ?? answer("Okay.");
        if (modelMs > 0) await new Promise((resolve) => setTimeout(resolve, modelMs));
        for (const event of reply) {
          yield event;
          if (event.type === "tool-call" && toolMs > 0) await new Promise((resolve) => setTimeout(resolve, toolMs));
        }
      },
      isBusy: () => isBusy,
      onChange: () => {},
      onOver: (reason) => ends.push(reason),
      warn: () => {},
    },
    VOICE,
    said,
  );
  return { conversation, log, asked, styles, speakers, ends, heardBytes, voices: () => voices, hear: (...all: Heard[]) => all.forEach((heard) => hear(heard)), loseEars: () => loseEars(), loseVoice: () => loseVoice(), setDumb: (next: boolean) => (isDumb = next) };
}

function answer(text: string): AgentEvent[] {
  return [
    { type: "text", text },
    { type: "step", messages: [{ role: "assistant", content: text }], usage },
    { type: "finished" },
  ];
}

const say = (text: string): Heard[] => [{ type: "started" }, { type: "words", text }, { type: "stopped" }, { type: "said", text }];

/** Lets time pass, and what waits for it happen. */
async function pass(ms: number) {
  for (let gone = 0; gone < ms; gone += 10) {
    mock.timers.tick(10);
    for (let turns = 0; turns < 12; turns += 1) await Promise.resolve();
  }
}
const last = (messages: ModelMessage[] = []) => messages.at(-1)?.content;

describe("Conversation", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] }));
  afterEach(() => mock.timers.reset());

  it("says hello first, in English, then listens, and answers what the user says", async () => {
    const { conversation, log, asked, hear } = call({ said: [], replies: [answer("Pasta. It is quick.")] });
    conversation.start();
    await pass(1_500);
    assert.match(log[0] ?? "", /^says (?:Hey|Hi)\b/);
    assert.deepEqual(log.slice(1, 3), ["speaking", "sound"]);
    assert.equal(log.at(-1), "listening");
    log.length = 0;

    hear(...say("What should I cook?"));
    await pass(3_000);
    assert.equal(last(asked[0]), "What should I cook?");
    assert.deepEqual(log, ["thinking", "says Pasta.", "says It is quick.", "speaking", "sound", "sound", "listening"]);
    assert.equal(last(conversation.said), "Pasta. It is quick.");
  });

  it("goes quiet at once when the user speaks, and remembers only what they heard", async () => {
    const { conversation, log, asked, hear, voices } = call({ replies: [answer("One two three four. Five six seven eight. Nine ten.")] });
    conversation.start();
    await pass(1_300);
    log.length = 0;
    hear({ type: "started" });
    assert.deepEqual(log, ["hold"]);
    hear({ type: "words", text: "wait" });
    assert.deepEqual(log, ["hold", "drop", "listening"]);
    assert.equal(voices(), 2);
    const heard = String(last(conversation.said));
    assert.ok(heard.startsWith("One two") && heard.endsWith("…") && !heard.includes("Nine"), heard);

    hear({ type: "stopped" }, { type: "said", text: "Wait, say that again." });
    await pass(500);
    assert.equal(last(asked[1]), "Wait, say that again.");
  });

  it("speaks as the user does, and as a woman when it has the voice of one", async () => {
    const { conversation, styles, speakers, hear } = call({ said: [], replies: [] });
    conversation.start();
    await pass(1_500);
    for (const said of ["What's up?", "यार, मुझे भूख लगी है।", "Okay.", "Talk to me in English please."]) {
      hear(...say(said));
      await pass(2_500);
    }
    assert.deepEqual(styles.map(({ language }) => language), ["English", "Hindi", "Hindi", "English"]);
    conversation.setVoice({ speaker: "ishita", isWoman: true, pace: 1 });
    await pass(1_500);
    hear(...say("Nice."), ...say("What's the time?"));
    await pass(1_500);
    assert.equal(styles.at(-1)?.isWoman, true);
    assert.equal(speakers.at(-1), "ishita");
  });

  it("lets the user hear a new voice at once, also in the middle of a sentence", async () => {
    const { conversation, log } = call({ replies: [answer("One two three four. Five six seven eight.")] });
    conversation.start();
    await pass(500);
    log.length = 0;
    conversation.setVoice({ speaker: "ishita", isWoman: true, pace: 1.15 });
    await pass(1_500);
    assert.deepEqual(log, ["drop", "listening", "says So, how do I sound now?", "speaking", "sound", "listening"]);
  });

  it("does not end like a helpdesk", async () => {
    const { conversation, log } = call({ replies: [answer("Done, it is in your chat. Anything else you need?")] });
    conversation.start();
    await pass(2_500);
    assert.deepEqual(log.filter((line) => line.startsWith("says")), ["says Done, it is in your chat."]);
    assert.equal(last(conversation.said), "Done, it is in your chat.");
  });

  it("says itself that something is on the screen, in the language of the call", async () => {
    const wants = (words: string, isAgreed: boolean): Thought[] => [
      { type: "text", text: words },
      { type: "step", messages: [{ role: "assistant", content: words }], usage },
      { type: "asked", isAgreed },
    ];
    const { conversation, log, hear } = call({ replies: [wants("Writing it now.", false), wants("", false), wants("", true), wants("Sending it.", true)] });
    const spoken = () => log.filter((entry) => entry.startsWith("says "));
    conversation.start();
    await pass(3_500);
    assert.equal(spoken()[0], "says Writing it now.");
    assert.match(spoken()[1] ?? "", /screen/);
    assert.match(String(last(conversation.said)), /^Writing it now\. .*approve/);
    log.length = 0;
    hear(...say("ரவிக்கும் அனுப்பு"));
    await pass(3_500);
    assert.match(spoken().join(), /\p{Script=Tamil}.*screen/u);
    log.length = 0;
    // What they allow for good is only on its way, and is not said twice.
    hear(...say("And tell Priya."));
    await pass(3_500);
    assert.deepEqual(spoken(), ["says Okay, on it."]);
    log.length = 0;
    hear(...say("And Meera."));
    await pass(3_500);
    assert.deepEqual(spoken(), ["says Sending it."]);
  });

  it("goes quiet when the user taps", async () => {
    const { conversation, log } = call({ replies: [answer("One two three four. Five six seven eight.")] });
    conversation.start();
    await pass(500);
    conversation.interrupt();
    assert.deepEqual(log.slice(-2), ["drop", "listening"]);
    assert.match(String(last(conversation.said)), /^One.*…$/);
  });

  it("goes on after a cough, and after a sign of listening", async () => {
    for (const noise of [[{ type: "started" }, { type: "stopped" }, { type: "said", text: "" }], say("हम्म")] as Heard[][]) {
      const { conversation, log, asked, hear } = call({ replies: [answer("A long story. With two parts.")] });
      conversation.start();
      await pass(500);
      log.length = 0;
      hear(...noise);
      assert.deepEqual(log, ["hold", "goOn"]);
      await pass(3_000);
      assert.equal(asked.length, 1);
      assert.equal(last(conversation.said), "A long story. With two parts.");
    }
  });

  it("goes on by itself when a noise does not end", async () => {
    const { conversation, log, hear } = call({ replies: [answer("A long story. With two parts.")] });
    conversation.start();
    await pass(500);
    log.length = 0;
    hear({ type: "started" });
    await pass(1_600);
    assert.deepEqual(log, ["hold", "goOn"]);
  });

  it("takes a yes for an answer when its question is nearly over", async () => {
    const { conversation, asked, hear } = call({ replies: [answer("Shall I look it up?")] });
    conversation.start();
    await pass(300);
    hear(...say("haan"));
    await pass(1_500);
    assert.deepEqual(asked[1]?.slice(-2).map(({ content }) => content), ["Shall I look it up?", "haan"]);
  });

  it("joins what the user adds before Dolphin made a sound", async () => {
    const never: AgentEvent[] = [];
    const { conversation, asked, hear } = call({ replies: [answer("Hey."), never] });
    conversation.start();
    await pass(1_500);
    hear(...say("Find me a hotel."));
    await pass(160);
    hear(...say("In Jaipur, for two nights."));
    await pass(500);
    assert.equal(last(asked.at(-1)), "Find me a hotel. In Jaipur, for two nights.");
  });

  it("waits when the words sound unfinished", async () => {
    const { conversation, asked, hear } = call({ replies: [answer("Hey.")] });
    conversation.start();
    await pass(1_500);
    hear(...say("I want to go to Goa and"));
    await pass(900);
    assert.equal(asked.length, 1);
    hear(...say("then to Hampi."));
    await pass(500);
    assert.equal(last(asked[1]), "I want to go to Goa and then to Hampi.");
  });

  it("fills a silence while it looks something up", async () => {
    const { conversation, log } = call({
      replies: [[{ type: "tool-call", callId: "1", tool: "searchWeb", input: {} }, ...answer("It is sunny.")]],
      said: [{ role: "user", content: "Hi" }, { role: "assistant", content: "Hey!" }],
    });
    conversation.start();
    conversation.tell({ event: "[Look it up.]" });
    await pass(4_000);
    assert.equal(log.filter((line) => line.startsWith("says")).at(-1), "says It is sunny.");
    assert.equal(log.filter((line) => line.startsWith("says")).length, 2);
  });

  it("says something soon when a tool takes long and nothing was said yet, and not twice", async () => {
    const search: AgentEvent = { type: "tool-call", callId: "1", tool: "search_memory", input: {} };
    const quick = call({ replies: [[search, ...answer("In March.")]], toolMs: 400 });
    quick.conversation.start();
    await pass(3_000);
    assert.deepEqual(quick.log.filter((line) => line.startsWith("says")), ["says In March."]);

    const slow = call({ replies: [[search, ...answer("In March.")]], toolMs: 4_000 });
    slow.conversation.start();
    await pass(2_000);
    assert.equal(slow.log.filter((line) => line.startsWith("says")).length, 1);
    await pass(4_000);
    assert.equal(slow.log.filter((line) => line.startsWith("says")).length, 2);
  });

  it("hangs up after its goodbye when the user asked for it", async () => {
    const { conversation, ends } = call({ replies: [answer("Bye now!")] });
    conversation.start();
    conversation.hangUp();
    await pass(500);
    assert.deepEqual(ends, []);
    await pass(1_000);
    assert.deepEqual(ends, ["goodbye"]);
    assert.equal(conversation.said.filter(({ content }) => content === "Bye now!").length, 1);
  });

  it("hangs up when both have said goodbye, even if the model does not", async () => {
    const { conversation, ends, hear } = call({ said: [], replies: [answer("ठीक है, bye! आराम करो।")] });
    conversation.start();
    await pass(1_500);
    hear(...say("अच्छा, अब call रखता हूँ, bye."));
    await pass(6_000);
    assert.deepEqual(ends, ["goodbye"]);
  });

  it("asks once when nobody speaks, and then hangs up", async () => {
    const { conversation, log, ends } = call();
    conversation.start();
    await pass(33_000);
    assert.ok(log.includes("says Hello? You still there?"));
    await pass(35_000);
    assert.deepEqual(ends, ["silence"]);
  });

  it("is patient while something is under way, or the user is muted", async () => {
    for (const isMuted of [true, false]) {
      const { conversation, log } = call({ isBusy: !isMuted });
      conversation.start();
      conversation.setMuted(isMuted);
      await pass(60_000);
      assert.ok(!log.includes("says Hello? You still there?"));
      conversation.close();
    }
  });

  it("does not wait for good when words come late, after the user has muted", async () => {
    const { conversation, log, ends, hear } = call({ said: [], replies: [answer("The treks are ready.")] });
    conversation.start();
    await pass(1_500);
    hear({ type: "started" });
    conversation.tell({ event: "[It is done]" });
    conversation.setMuted(true);
    await pass(300);
    hear({ type: "stopped" });
    await pass(6_000);
    assert.ok(log.includes("says The treks are ready."));
    await pass(200_000);
    assert.deepEqual(ends, ["silence"]);
  });

  it("brings up news only when nobody speaks", async () => {
    const { conversation, asked, hear } = call({ replies: [answer("Hey."), answer("Sure."), answer("Your plan is ready.")] });
    conversation.start();
    await pass(1_500);
    hear({ type: "started" }, { type: "words", text: "by the way" });
    conversation.tell({ event: "[The plan is done.]" });
    await pass(1_500);
    hear({ type: "words", text: "by the way thanks" });
    await pass(1_500);
    assert.equal(asked.length, 1);
    hear({ type: "stopped" }, { type: "said", text: "By the way, thanks." });
    await pass(4_000);
    assert.deepEqual(asked.slice(1).map(last), ["By the way, thanks.", "[The plan is done.]"]);
  });

  it("says that something went wrong, and stays on the line", async () => {
    const { conversation, log, ends } = call({
      replies: [answer("Hey."), [{ type: "failed", failure: { reason: "unavailable", message: "test" } }]],
    });
    conversation.start();
    await pass(1_500);
    conversation.tell({ event: "[Go on.]" });
    await pass(3_000);
    assert.ok(log.some((line) => line.startsWith("says Sorry")));
    assert.equal(log.at(-1), "listening");
    assert.deepEqual(ends, []);
  });

  it("says a sentence again when the voice broke off, but gives up on one that keeps breaking", async () => {
    const { conversation, log, ends, loseVoice } = call({ replies: [answer("Hey you!")] });
    conversation.start();
    await Promise.resolve();
    for (let turns = 0; turns < 12; turns += 1) await Promise.resolve();
    loseVoice();
    await pass(1_500);
    assert.deepEqual(log.filter((line) => line.startsWith("says")), ["says Hey you!", "says Hey you!"]);
    assert.equal(log.at(-1), "listening");
    // An outage of some seconds is waited out, with longer and longer pauses.
    for (const wait of [500, 1_000, 2_000, 4_000]) {
      loseVoice();
      await pass(wait);
      assert.deepEqual(ends, []);
    }
    loseVoice();
    assert.deepEqual(ends, ["trouble"]);
  });

  it("hangs up on a voice that says nothing, and says it with another", async () => {
    const { conversation, log, setDumb } = call({ replies: [answer("Hey you!")] });
    setDumb(true);
    conversation.start();
    await pass(5_900);
    setDumb(false);
    await pass(2_000);
    assert.deepEqual(log.slice(-3), ["speaking", "sound", "listening"]);
  });

  it("does not wait for good when the ears hear someone and then say nothing", async () => {
    const { conversation, asked, ends, hear } = call({ replies: [answer("Hey.")] });
    conversation.start();
    await pass(1_500);
    hear({ type: "started" }, { type: "words", text: "Find me a hotel." });
    await pass(6_000);
    assert.equal(last(asked[1]), "Find me a hotel.");
    hear({ type: "started" });
    await pass(75_000);
    assert.deepEqual(ends, ["silence"]);
  });

  it("remembers all of what was heard to the end, whatever the length of the sound", async () => {
    // A third of a millisecond is left over.
    const { conversation } = call({ replies: [answer("It costs 500 rupees.")], sound: Buffer.alloc(48_016) });
    conversation.start();
    await pass(1_500);
    assert.equal(last(conversation.said), "It costs 500 rupees.");
  });

  it("answers what it was asked when its server went away", async () => {
    const { conversation, asked } = call({ said: [{ role: "user", content: "What is 2+2?" }] });
    conversation.start();
    await pass(500);
    assert.equal(last(asked[0]), "What is 2+2?");
  });

  it("does not greet again when it goes on with a call", async () => {
    const { conversation, log } = call({ said: [{ role: "user", content: "Hi" }, { role: "assistant", content: "Hey!" }] });
    conversation.start();
    await pass(1_000);
    assert.deepEqual(log, ["listening"]);
  });

  describe("a word that turns out to be nothing", () => {
    const question: ModelMessage[] = [{ role: "user", content: "What is the weather in Pune?" }];
    const nothing: Heard = { type: "said", text: "" };

    it("does not stop an answer that is being written", async () => {
      const { conversation, log, asked, hear } = call({ said: [...question], replies: [answer("It is sunny.")], modelMs: 600 });
      conversation.start();
      await pass(200);
      hear({ type: "started" }, { type: "words", text: "the" });
      await pass(300);
      hear({ type: "stopped" }, nothing);
      await pass(3_000);
      assert.equal(asked.length, 1);
      assert.ok(log.includes("says It is sunny."));
      assert.equal(last(conversation.said), "It is sunny.");
    });

    it("lets Dolphin go on where it was", async () => {
      const { conversation, log, asked, hear } = call({ replies: [answer("One two three four. Five six seven eight.")] });
      conversation.start();
      await pass(500);
      log.length = 0;
      hear({ type: "started" }, { type: "words", text: "is" }, { type: "stopped" }, nothing);
      await pass(3_000);
      assert.deepEqual(log.slice(0, 2), ["hold", "goOn"]);
      assert.equal(asked.length, 1);
      assert.equal(last(conversation.said), "One two three four. Five six seven eight.");
    });

    it("is made good when it sounded so clear that Dolphin stopped", async () => {
      const spoken = call({ replies: [answer("One two three four. Five six seven eight."), answer("So, five.")] });
      spoken.conversation.start();
      await pass(500);
      spoken.hear({ type: "started" }, { type: "words", text: "the old man said" }, { type: "stopped" }, nothing);
      await pass(500);
      assert.match(String(last(spoken.asked[1])), /^\[A noise cut you off/);

      // The question is still open, so nothing has to be explained.
      const written = call({ said: [...question], replies: [answer("It is sunny."), answer("It is sunny.")], modelMs: 600 });
      written.conversation.start();
      await pass(200);
      written.hear({ type: "started" }, { type: "words", text: "the old man" }, { type: "stopped" }, nothing);
      await pass(1_500);
      assert.equal(last(written.asked[1]), "What is the weather in Pune?");
      assert.ok(written.log.includes("says It is sunny."));
    });

    it("does not go round in circles next to a radio", async () => {
      const { conversation, asked, hear } = call({ replies: [] });
      conversation.start();
      for (let time = 0; time < 6; time += 1) {
        await pass(300);
        hear({ type: "started" }, { type: "words", text: "the old man said" }, { type: "stopped" }, nothing);
      }
      await pass(1_000);
      assert.equal(asked.length, 3);
    });

    it("gets no answer when it is only a horn that sounded like the beginning of a sentence", async () => {
      const { conversation, asked, hear } = call({ replies: [answer("Hey.")] });
      conversation.start();
      await pass(1_500);
      hear(...say("So."));
      await pass(4_000);
      assert.equal(asked.length, 1);
      hear(...say("So,"));
      await pass(500);
      hear(...say("what is the time?"));
      await pass(500);
      assert.equal(last(asked[1]), "So, what is the time?");
    });
  });

  it("does not stop for a yes in the middle of what it explains, in any letters", async () => {
    for (const yes of ["यस", "yes", "ஆமா", "Okay, thanks."]) {
      const { conversation, asked, hear } = call({ replies: [answer("There are three. The first is long. The second is short.")] });
      conversation.start();
      await pass(500);
      hear(...say(yes));
      await pass(4_000);
      assert.equal(asked.length, 1, yes);
      assert.equal(last(conversation.said), "There are three. The first is long. The second is short.");
    }
  });

  it("does not drop a search because the user is polite, and takes it up again when they said something else", async () => {
    const search: AgentEvent = { type: "tool-call", callId: "1", tool: "searchWeb", input: {} };
    const polite = call({ said: [{ role: "user", content: "Find flights to Goa." }], replies: [[search, ...answer("Two flights.")]], toolMs: 3_000 });
    polite.conversation.start();
    await pass(1_500);
    polite.hear(...say("Okay, thanks."));
    await pass(4_000);
    assert.equal(polite.asked.length, 1);
    assert.ok(polite.log.includes("says Two flights."));

    const other = call({ said: [{ role: "user", content: "Find flights to Goa." }], replies: [[search, ...answer("Two flights.")]], toolMs: 3_000 });
    other.conversation.start();
    await pass(1_500);
    other.hear(...say("Only in the morning."));
    await pass(1_000);
    assert.match(String(other.asked[1]?.at(-2)?.content), /^\[You had begun to look something up/);
    assert.equal(last(other.asked[1]), "Only in the morning.");
  });

  describe("a noise that does not end after the user", () => {
    it("does not keep them waiting, and they are not answered twice", async () => {
      const { conversation, log, asked, hear } = call({ replies: [answer("Hey."), answer("There are two hotels.")] });
      conversation.start();
      await pass(1_500);
      hear({ type: "started" }, { type: "words", text: "Find me a hotel in Goa" });
      for (let time = 0; time < 7; time += 1) {
        await pass(300);
        hear({ type: "words", text: "Find me a hotel in Goa" });
      }
      assert.equal(last(asked[1]), "Find me a hotel in Goa");
      await pass(300);
      // The noise is over, and all of it comes once more.
      hear({ type: "stopped" }, { type: "said", text: "Find me a hotel in Goa." });
      await pass(3_000);
      assert.equal(asked.length, 2);
      assert.ok(log.includes("says There are two hotels."));
    });

    it("hears what they add", async () => {
      const { conversation, asked, hear } = call({ replies: [answer("Hey.")], modelMs: 400 });
      conversation.start();
      await pass(2_000);
      hear({ type: "started" }, { type: "words", text: "Find me a hotel in Goa" });
      await pass(1_800);
      assert.equal(asked.length, 2);
      hear({ type: "stopped" }, { type: "said", text: "Find me a hotel in Goa for two nights." });
      await pass(1_000);
      assert.equal(last(asked.at(-1)), "Find me a hotel in Goa for two nights.");
    });
  });

  it("answers after 45 seconds, whoever goes on talking", async () => {
    const { conversation, asked, hear } = call({ replies: [answer("Hey.")] });
    conversation.start();
    await pass(1_500);
    for (let time = 0; time < 47; time += 1) {
      hear(...say("and then he told me that"));
      await pass(1_000);
    }
    assert.equal(asked.length, 2);
  });

  it("says that it is there when somebody asks for it, and still answers", async () => {
    const { conversation, log, asked, hear } = call({ said: [{ role: "user", content: "What is the time?" }], replies: [answer("Ten past nine.")], modelMs: 2_500 });
    conversation.start();
    await pass(200);
    for (let time = 0; time < 3; time += 1) {
      hear(...say("Hello?"));
      await pass(700);
    }
    await pass(3_000);
    assert.equal(asked.length, 1);
    const spoken = log.filter((line) => line.startsWith("says"));
    assert.equal(spoken.length, 2);
    assert.equal(spoken[1], "says Ten past nine.");
  });

  it("gives whoever pauses in a sentence more time from then on", async () => {
    const { conversation, asked, hear } = call({ replies: [answer("Hey."), [], [], []] });
    conversation.start();
    await pass(1_500);
    hear(...say("I need a train."));
    await pass(200);
    assert.equal(asked.length, 2);
    hear(...say("To Pune."));
    await pass(200);
    assert.equal(asked.length, 3);
    hear(...say("Tomorrow."));
    await pass(400);
    assert.equal(asked.length, 3);
    await pass(100);
    assert.equal(last(asked[3]), "I need a train. To Pune. Tomorrow.");
  });

  it("waits without a word when they ask for a moment", async () => {
    const { conversation, log, asked, hear } = call({ replies: [answer("Hey.")] });
    conversation.start();
    await pass(1_500);
    log.length = 0;
    hear(...say("एक second रुको।"));
    await pass(10_000);
    assert.equal(asked.length, 1);
    assert.deepEqual(log, ["listening"]);
    hear(...say("What is the time?"));
    await pass(500);
    assert.equal(last(asked[1]), "एक second रुको। What is the time?");
    // As an answer it is one.
    const timer = call({ replies: [answer("For how long?")] });
    timer.conversation.start();
    await pass(1_500);
    timer.hear(...say("One minute."));
    await pass(1_000);
    assert.equal(last(timer.asked[1]), "One minute.");
  });

  it("takes a yes also when something comes after the question, but never a hmm", async () => {
    const yes = call({ replies: [answer("Should I set it for six? Just say yes.")] });
    yes.conversation.start();
    await pass(800);
    yes.hear(...say("हाँ"));
    await pass(1_000);
    assert.deepEqual(yes.asked[1]?.slice(-2).map(({ content }) => content), ["Should I set it for six? Just say yes.", "हाँ"]);

    const hmm = call({ replies: [answer("Should I delete it?")] });
    hmm.conversation.start();
    await pass(300);
    hmm.hear(...say("हम्म"));
    await pass(3_000);
    assert.equal(hmm.asked.length, 1);
  });

  it("does not take its own voice from the loudspeaker for the user", async () => {
    const { conversation, log, asked, hear } = call({ replies: [answer("There are three good treks near Manali. The first is long.")] });
    conversation.start();
    await pass(1_200);
    log.length = 0;
    hear({ type: "started" }, { type: "words", text: "good treks near" });
    assert.deepEqual(log, ["hold", "goOn"]);
    hear({ type: "stopped" }, { type: "said", text: "Good treks near Manali." });
    await pass(1_300);
    assert.equal(asked.length, 1);

    // The echo of the last words ends when they are over.
    const late = call({ replies: [answer("Shall we book the early train?")] });
    late.conversation.start();
    await pass(900);
    late.hear({ type: "started" });
    await pass(500);
    late.hear({ type: "stopped" }, { type: "said", text: "Book the early train." });
    await pass(1_000);
    assert.equal(late.asked.length, 1);
    // Whoever answers with the same words takes longer than that.
    late.hear({ type: "started" });
    await pass(800);
    late.hear({ type: "stopped" }, { type: "said", text: "Book the early train." });
    await pass(1_000);
    assert.equal(last(late.asked[1]), "Book the early train.");
  });

  it("does not stutter next to a road, and still stops for words", async () => {
    const story = Array.from({ length: 12 }, (_, at) => `This is part ${at}.`).join(" ");
    const { conversation, log, hear } = call({ replies: [answer(story)] });
    conversation.start();
    await pass(300);
    for (let time = 0; time < 3; time += 1) {
      hear({ type: "started" }, { type: "stopped" }, { type: "said", text: "" });
      await pass(1_000);
    }
    log.length = 0;
    hear({ type: "started" }, { type: "stopped" }, { type: "said", text: "" });
    assert.deepEqual(log, []);
    hear({ type: "started" }, { type: "words", text: "which" });
    assert.deepEqual(log, ["hold"]);
    hear({ type: "words", text: "which one is cheap" });
    assert.deepEqual(log, ["hold", "drop", "listening"]);
  });

  it("opens one line for the last of many voices", async () => {
    const { conversation, voices, speakers } = call({ replies: [answer("Hey.")] });
    conversation.start();
    await pass(1_500);
    conversation.setVoice(VOICE);
    assert.equal(voices(), 1);
    for (let time = 0; time < 50; time += 1) conversation.setVoice({ speaker: `voice ${time}`, isWoman: true, pace: 1 });
    await pass(1_000);
    assert.equal(voices(), 3);
    assert.equal(speakers.at(-1), "voice 49");
  });

  it("goes on filling a long silence, but not for ever", async () => {
    const { conversation, log } = call({ said: [{ role: "user", content: "मुझे कल का plan बताओ।" }, { role: "assistant", content: "ठीक है।" }, { role: "user", content: "No." }], replies: [answer("कल छुट्टी है।")], modelMs: 40_000 });
    conversation.start();
    await pass(39_000);
    const spoken = log.filter((line) => line.startsWith("says"));
    assert.equal(spoken.length, 3);
    // In the language of the call, whatever their last word was.
    for (const line of spoken) assert.match(line, /\p{Script=Devanagari}/u);
    assert.notEqual(spoken[1], spoken[2]);
  });

  describe("a line that breaks", () => {
    it("loses nothing when the app has all of the sound", async () => {
      const { conversation, log, asked } = call({ replies: [answer("One two three four. Five six seven eight.")] });
      conversation.start();
      await pass(500);
      log.length = 0;
      assert.ok(conversation.away() > 1_000);
      await pass(700);
      conversation.back(0);
      await pass(2_000);
      assert.deepEqual(log, ["speaking", "listening"]);
      assert.equal(asked.length, 1);
      assert.equal(last(conversation.said), "One two three four. Five six seven eight.");
    });

    it("has Dolphin say again what never got there", async () => {
      const { conversation, log, asked } = call({ replies: [answer("One two three four. Five six seven eight."), answer("Five six.")] });
      conversation.start();
      await pass(300);
      conversation.away();
      await pass(1_000);
      log.length = 0;
      conversation.back(1_000);
      await pass(500);
      assert.deepEqual(log.slice(0, 2), ["drop", "listening"]);
      const [before, note] = asked[1]?.slice(-2) ?? [];
      assert.equal(before?.content, "One two three four.…");
      assert.match(String(note?.content), /^\[Their line was gone/);

      // It was over before the line was back.
      const over = call({ replies: [answer("One two three four."), answer("Four.")] });
      over.conversation.start();
      over.conversation.away();
      await pass(2_000);
      over.conversation.back(900);
      await pass(500);
      assert.match(String(last(over.asked[1])), /^\[Their line was gone/);
    });

    it("waits for the other half of a sentence", async () => {
      const { conversation, asked, hear } = call({ replies: [answer("Hey.")] });
      conversation.start();
      await pass(1_500);
      hear({ type: "started" }, { type: "words", text: "Remind me to call" });
      conversation.away();
      await pass(2_000);
      assert.equal(asked.length, 1);
      conversation.back(0);
      hear({ type: "words", text: "Remind me to call the doctor" });
      await pass(400);
      hear({ type: "stopped" }, { type: "said", text: "Remind me to call the doctor at six." });
      await pass(500);
      assert.equal(asked.length, 2);
      assert.equal(last(asked[1]), "Remind me to call the doctor at six.");
    });

    it("does not wait for somebody who is not coming back", async () => {
      const { conversation, asked, hear } = call({ replies: [answer("Hey.")] });
      conversation.start();
      await pass(1_500);
      hear(...say("What is the time?"));
      conversation.away();
      await pass(2_900);
      assert.equal(asked.length, 1);
      await pass(200);
      assert.equal(last(asked[1]), "What is the time?");
    });
  });

  it("lets the next ears hear again what the last ones have not finished", async () => {
    const { conversation, asked, hear, heardBytes, loseEars } = call({ replies: [answer("Hey.")] });
    const speak = (seconds: number) => {
      for (let block = 0; block < seconds * 25; block += 1) conversation.hear(Buffer.alloc(1_280, 7));
    };
    conversation.start();
    await pass(1_500);
    hear({ type: "started" });
    speak(2);
    hear({ type: "words", text: "Remind me to call" });
    loseEars();
    speak(1);
    await pass(10);
    assert.deepEqual(heardBytes, [64_000, 96_000]);
    hear({ type: "started" }, { type: "words", text: "Remind me to call mom" }, { type: "stopped" }, { type: "said", text: "Remind me to call mom at six." });
    await pass(500);
    assert.equal(asked.length, 2);
    assert.equal(last(asked[1]), "Remind me to call mom at six.");
    // What has become words is not sent once more.
    loseEars();
    await pass(1_000);
    assert.ok((heardBytes[2] ?? 0) <= 16_000, `${heardBytes[2]}`);
  });

  it("tells the ears that no more comes when the user mutes in the middle of a sentence", async () => {
    const { conversation, log, asked, hear } = call({ replies: [answer("Hey.")] });
    conversation.start();
    await pass(1_500);
    log.length = 0;
    hear({ type: "started" }, { type: "words", text: "Call mom" });
    conversation.setMuted(true);
    assert.deepEqual(log, ["end of words"]);
    await pass(600);
    hear({ type: "stopped" }, { type: "said", text: "Call mom at six." });
    await pass(500);
    assert.deepEqual(asked.slice(1).map(last), ["Call mom at six."]);
  });

  it("does not think that they have heard a sentence that has no sound yet", async () => {
    const { conversation, hear } = call({ replies: [answer("Yes. The bank wants both signatures by Thursday.")], voiceMs: 300 });
    conversation.start();
    await pass(450);
    hear(...say("रुको"));
    const heard = conversation.said.filter(({ role }) => role === "assistant").map(({ content }) => String(content)).join(" ");
    assert.ok(!heard.includes("bank"), heard);
  });

  it("counts what happened, without a word of what was said", async () => {
    const { conversation, hear } = call({ replies: [answer("One two three four. Five six seven eight.")] });
    conversation.start();
    await pass(500);
    hear({ type: "started" }, { type: "stopped" }, { type: "said", text: "" });
    await pass(300);
    hear(...say("Stop, my card number is secret."));
    await pass(2_000);
    conversation.close();
    const numbers = conversation.numbers();
    assert.deepEqual([numbers.answers, numbers.cutIns, numbers.pauses, numbers.pausesForNothing, numbers.nothingHeard], [2, 1, 2, 1, 1]);
    assert.ok((numbers.usualWaitMs ?? 0) >= 150 && (numbers.usualWaitMs ?? 0) < 400, `${numbers.usualWaitMs}`);
    assert.ok(Object.values(numbers).every((value) => value === null || typeof value === "number"));
  });
});
