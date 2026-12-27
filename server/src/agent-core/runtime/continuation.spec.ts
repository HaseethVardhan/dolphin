import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { withoutLastWord } from "./continuation.ts";

describe("withoutLastWord", () => {
  for (const [what, text, rest] of [
    ["a word that may be cut in half", "add(a, b) {\n  ret", "add(a, b) {\n  "],
    ["a Hindi word", "नदियाँ पहाड़ों से निकल", "नदियाँ पहाड़ों से "],
    ["nothing after a space", "wide and ", "wide and "],
    ["a list item with its mark", "- Apple\n- Man", "- Apple\n"],
    ["a numbered item with its mark", "1. Wake up\n  2. E", "1. Wake up\n"],
    ["a lone mark", "- Apple\n-", "- Apple\n"],
    ["the word but not a dash in a sentence", "cats - do", "cats - "],
    ["the only word", "Hel", ""],
    ["a link with its words, however long its address is", "See [Flipkart](https://www.flipkart.com/apple-iphone-15-blue-128-gb/p/itmbf14e", "See "],
    ["a list item that is only a link", "- [One](https://one.in)\n- [Two](https://tw", "- [One](https://one.in)\n"],
    ["half of a long address", "It is at https://www.flipkart.com/apple-iphone-15-blue-128-gb/p/itmbf14e", "It is at "],
    ["nothing from a language without spaces", "川".repeat(60), "川".repeat(60)],
  ] as const) {
    it(`drops ${what}`, () => assert.equal(withoutLastWord(text), rest));
  }
});
