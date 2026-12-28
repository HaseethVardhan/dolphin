import assert from "node:assert/strict";
import { afterEach, it, mock } from "node:test";

import { describeWork } from "./describe-work.ts";

afterEach(() => mock.timers.reset());

it("says the same a minute later, so that the chat after it can be read from the cache", () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-28T08:40:00Z") });
  const jobs = [{ id: "3f2a91bc-0000", title: "Finding treks", status: "working" as const, createdAt: new Date("2026-12-28T08:35:00Z") }];
  const parts = [{ jobId: "3f2a91bc-0000", kind: "research" as const, title: "Easy treks", status: "working" as const }];
  const before = describeWork(jobs, parts);
  mock.timers.tick(61_000);

  assert.equal(describeWork(jobs, parts), before);
  assert.match(before, /"Finding treks" \(id 3f2a91bc\), started at 2:05\spm in India\. Done: nothing yet\. Still on: Easy treks\./i);
});
