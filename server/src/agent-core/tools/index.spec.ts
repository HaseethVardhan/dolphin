import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { subjectOf } from "./index.ts";

describe("subjectOf", () => {
  it("names the place whose time is checked", () => {
    assert.equal(subjectOf("getCurrentTime", { timeZone: "America/New_York" }), "New York");
    assert.equal(subjectOf("getCurrentTime", { timeZone: "America/Argentina/Buenos_Aires" }), "Buenos Aires");
    assert.equal(subjectOf("getCurrentTime", { timeZone: "UTC" }), "UTC");
  });

  it("names what is searched for, in few words", () => {
    assert.equal(subjectOf("searchWeb", { query: " weather  in Pune\n" }), "weather in Pune");
    assert.equal(
      subjectOf("searchWeb", { query: "The latest news about the Indian cricket team and its tour of Australia" }),
      "The latest news about the Indian cricket team and its tour…",
    );
    assert.equal(subjectOf("searchWeb", { query: " " }), null);
  });

  it("names the sites that are read, without the rest of the address", () => {
    const page = "https://www.bbc.com/news?token=secret";
    assert.equal(subjectOf("readWebPages", { urls: [page] }), "bbc.com");
    assert.equal(subjectOf("readWebPages", { urls: ["bbc.com/a", page] }), "bbc.com");
    assert.equal(subjectOf("readWebPages", { urls: [page, "https://a.in", "https://b.in"] }), "bbc.com and 2 more");
    assert.equal(subjectOf("readWebPages", { urls: [5, "javascript:alert(1)"] }), null);
    assert.equal(subjectOf("readWebPages", { urls: page }), null);
  });

  it("says nothing about input that makes no sense, or a tool it does not know", () => {
    for (const input of [null, undefined, "London", {}, { timeZone: 5 }, { timeZone: "" }]) {
      assert.equal(subjectOf("getCurrentTime", input), null);
    }
    assert.equal(subjectOf("oldTool", { timeZone: "UTC" }), null);
    assert.equal(subjectOf("toString", {}), null);
  });
});
