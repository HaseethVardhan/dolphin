import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { subjectOf } from "./index.ts";

describe("subjectOf", () => {
  it("names the place whose time is checked", () => {
    assert.equal(subjectOf("getCurrentTime", { timeZone: "America/New_York" }), "New York");
    assert.equal(subjectOf("getCurrentTime", { timeZone: "America/Argentina/Buenos_Aires" }), "Buenos Aires");
    assert.equal(subjectOf("getCurrentTime", { timeZone: "UTC" }), "UTC");
  });

  it("says nothing about input that makes no sense, or a tool it does not know", () => {
    for (const input of [null, undefined, "London", {}, { timeZone: 5 }, { timeZone: "" }]) {
      assert.equal(subjectOf("getCurrentTime", input), null);
    }
    assert.equal(subjectOf("oldTool", { timeZone: "UTC" }), null);
    assert.equal(subjectOf("toString", {}), null);
  });
});
