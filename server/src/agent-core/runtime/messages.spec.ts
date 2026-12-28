import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createSummaryMessage, type ModelMessage, validateModelMessages } from "ai";

import { estimateTokens, fitContext, withoutRepeats, withoutToolSyntax } from "./messages.ts";

const user = (content: string): ModelMessage => ({ role: "user", content });
const search = (id: string, value: string): ModelMessage[] => [
  { role: "assistant", content: [{ type: "tool-call", toolCallId: id, toolName: "searchWeb", input: {} }] },
  { role: "tool", content: [{ type: "tool-result", toolCallId: id, toolName: "searchWeb", output: { type: "text", value } }] },
];
/** About as many tokens as asked for. */
const words = (tokens: number) => "word ".repeat(tokens * 0.8);

describe("estimateTokens", () => {
  // What Sarvam counted for 150 times the same line.
  for (const [name, line, real] of [
    ["English", "The train to Pune leaves at nine and we need two tickets for it. ", 2261],
    ["Hinglish", "Mummy papa ke liye Jaipur ka teen din ka plan banao, kam chalna pade. ", 2712],
    ["prices", "| Redmi Note 13 | ₹17,999 | 5000 mAh | 6.67 in | 2026-11-04 |\n", 6310],
    ["links", "- [Livemint](https://www.livemint.com/technology/gadgets/best-phones-under-20000-11735189234567.html): 4.3/5\n", 8260],
  ] as const) {
    it(`is about right for ${name}`, () => {
      const estimate = estimateTokens([user(line.repeat(150))]);
      assert.ok(estimate > real * 0.95 && estimate < real * 1.25, `${estimate} for ${real}`);
    });
  }

  it("goes by the count that Sarvam refuses a request by, which is high for Indian scripts", () => {
    const line = "നാളെ രാവിലെ കൊച്ചിയിലേക്ക് പോകണം, നല്ല ഹോട്ടൽ കണ്ടെത്തൂ. ";
    const estimate = estimateTokens([user(`${line.repeat(Math.ceil(420_000 / line.length))}\nSay hi.`)]);
    assert.ok(Math.abs(estimate / 281_867 - 1) < 0.01, String(estimate));
  });
});

describe("fitContext", () => {
  const summary = createSummaryMessage("The notes.");
  const question = user("And now?");

  it("changes nothing while everything fits", () => {
    const history = [summary, user("Hi"), question];
    const turn = search("a", words(500));
    assert.deepEqual(fitContext(history, turn, 5_000), [...history, ...turn]);
  });

  it("drops the oldest messages, but never the summary, the question or the latest result", () => {
    const old = Array.from({ length: 20 }, (_, index) => user(`${index} ${words(1_000)}`));
    const turn = [...search("a", words(3_000)), ...search("b", words(3_000))];

    const fitted = fitContext([summary, ...old, question], turn, 12_000);

    assert.ok(estimateTokens(fitted) <= 12_000);
    assert.equal(fitted[0], summary);
    assert.ok(fitted.includes(question));
    assert.ok(fitted.includes(old.at(-1)!) && !fitted.includes(old[0]!));
    assert.deepEqual(fitted.slice(-2), turn.slice(-2));
    assert.ok(validateModelMessages({ messages: fitted }).valid);
  });

  it("lets what is left start with a question", () => {
    const old = Array.from({ length: 10 }, (_, index): ModelMessage[] => [user(words(100)), { role: "assistant", content: `${index} ${words(900)}` }]).flat();
    for (const most of [3_000, 3_300, 3_600, 3_900]) assert.equal(fitContext([...old, question], [], most)[0]?.role, "user");
  });

  it("shortens the latest results too when many pages were read at once", () => {
    const calls = Array.from({ length: 8 }, (_, index) => search(String(index), words(5_000))).flat();
    const contentOf = (role: string) =>
      calls.flatMap((message) => (message.role === role ? (message.content as object[]) : []));
    const turn = ["assistant", "tool"].map((role) => ({ role, content: contentOf(role) })) as ModelMessage[];

    const fitted = fitContext([question], turn, 20_000);

    assert.ok(estimateTokens(fitted) <= 20_000);
    assert.equal(fitted.at(-1)?.content.length, 8);
    assert.ok(validateModelMessages({ messages: fitted }).valid);
  });
});

it("leaves an answer about tool calls whole, and takes out a call that was written as text", () => {
  for (const answer of [
    "Llama writes `<function=get_weather>{}</function>`, and you run it.\n\n1. Parse it.",
    "It looks like this:\n```xml\n<tool_call>\n{}\n</tool_call>\n```\nThen send the result back.",
  ]) {
    assert.equal(withoutToolSyntax(answer), answer);
    assert.equal(withoutToolSyntax(`${answer}\n<tool_call>{}`), answer);
  }
  assert.equal(withoutToolSyntax("On it. <function=searchWeb>"), "On it.");
});

it("cuts a text back to where it begins to say the same again and again", () => {
  const plan = "Day one: walk through the old town, eat at the market and rest. Day two: take the early bus to the lake. ";
  const start = Array.from({ length: 40 }, (_, index) => `${index}. Something else is said here.`).join("\n");
  const cut = withoutRepeats(`${start}\n${plan.repeat(90)}Day one: wa`) ?? "";
  assert.ok(cut.startsWith(start), cut.slice(0, 50));
  assert.ok(cut.length < start.length + 3 * plan.length, String(cut.length));

  const table = Array.from({ length: 200 }, (_, index) => `| Item ${index} | ₹100 | yes | yes | yes |`).join("\n");
  for (const text of [start, table, "short ".repeat(5)]) assert.equal(withoutRepeats(text), null);
});
