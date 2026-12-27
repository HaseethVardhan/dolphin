import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Buckets } from "./buckets.ts";

describe("Buckets", () => {
  it("lets a few through at once, and then one after the other", () => {
    const buckets = new Buckets(3, 0.5);
    assert.deepEqual([1, 2, 3, 4].map(() => buckets.take("a", 0)), [0, 0, 0, 2]);
    assert.equal(buckets.take("a", 1_000), 1);
    assert.equal(buckets.take("a", 2_000), 0);
    assert.equal(buckets.take("a", 2_000), 2);
  });

  it("holds nobody back for somebody else", () => {
    const buckets = new Buckets(1, 1);
    assert.equal(buckets.take("a", 0), 0);
    assert.equal(buckets.take("b", 0), 0);
    assert.equal(buckets.take("a", 0), 1);
  });

  it("does not get worse for whoever keeps asking", () => {
    const buckets = new Buckets(1, 1);
    buckets.take("a", 0);
    for (let now = 0; now < 900; now += 100) assert.equal(buckets.take("a", now), 1);
    assert.equal(buckets.take("a", 1_000), 0);
  });

  it("never gives more than the most at once, however long somebody was away", () => {
    const buckets = new Buckets(2, 10);
    buckets.take("a", 0);
    assert.deepEqual([1, 2, 3].map(() => buckets.take("a", 1_000_000)), [0, 0, 1]);
  });

  it("forgets who has all of it back", () => {
    const buckets = new Buckets(2, 1);
    buckets.take("a", 0);
    buckets.take("b", 5_000);
    buckets.tidy(5_100);
    assert.equal(buckets.size, 1);
    buckets.tidy(10_000);
    assert.equal(buckets.size, 0);
  });
});
