import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { asSchema } from "ai";

import {
  agentTools,
  CALENDAR_TOOLS,
  DOCS_TOOLS,
  DRIVE_TOOLS,
  GITHUB_TOOLS,
  LINKEDIN_TOOLS,
  MAIL_TOOLS,
  MAPS_TOOLS,
  SHEETS_TOOLS,
} from "../agent-core/tools/index.ts";
import { GOOGLE_DOCS_TOOLS } from "./docs/docs-client.ts";
import { GOOGLE_DRIVE_TOOLS } from "./drive/drive-client.ts";
import { GITHUB_TOOLS as AT_GITHUB } from "./github/github-client.ts";
import { LINKEDIN_TOOLS as AT_LINKEDIN } from "./linkedin/linkedin-client.ts";
import { GOOGLE_SHEETS_TOOLS } from "./sheets/sheets-client.ts";

const APP_TOOLS = [...MAIL_TOOLS, ...CALENDAR_TOOLS, ...DRIVE_TOOLS, ...DOCS_TOOLS, ...SHEETS_TOOLS, ...MAPS_TOOLS, ...GITHUB_TOOLS, ...LINKEDIN_TOOLS];

const schemaOf = (tool: keyof typeof agentTools) => asSchema(agentTools[tool].inputSchema as Parameters<typeof asSchema>[0]).jsonSchema;

function descriptionsIn(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  const { description } = value as { description?: unknown };
  return [...(typeof description === "string" ? [description] : []), ...Object.values(value).flatMap(descriptionsIn)];
}

describe("the tools of the apps", () => {
  it("are described in whole sentences, and name no tool that is not there", async () => {
    for (const name of APP_TOOLS) {
      const words = [String(agentTools[name].description), ...descriptionsIn(await schemaOf(name))];
      for (const text of words) {
        assert.match(text, /(?:[.!?)]|`)$/, `${name}: "${text}"`);
        assert.doesNotMatch(text, /\b(?:GMAIL|GOOGLE[A-Z]*|GITHUB|LINKEDIN)_[A-Z]/, `${name}: "${text}"`);
        for (const [, other = ""] of text.matchAll(/`((?:drive|docs|sheets|github|linkedin|maps)_[a-z_]+)`/g)) {
          assert.ok(other in agentTools, `${name} speaks of ${other}, which is not there`);
        }
      }
    }
  });

  it("send nothing that Composio would never get", async () => {
    // What our tools take is handed on by name, and what the client does not know is left out without a word.
    const clients: [readonly (keyof typeof agentTools)[], Record<string, readonly string[]>, string[]][] = [
      [DRIVE_TOOLS, GOOGLE_DRIVE_TOOLS, []],
      [DOCS_TOOLS, GOOGLE_DOCS_TOOLS, []],
      [SHEETS_TOOLS, GOOGLE_SHEETS_TOOLS, []],
      [GITHUB_TOOLS, AT_GITHUB, ["isNewBranch"]],
      [LINKEDIN_TOOLS, AT_LINKEDIN, []],
    ];
    for (const [tools, client, ours] of clients) {
      const known = Object.values(client).map((names) => new Set(names));
      for (const tool of tools) {
        const names = Object.keys((await schemaOf(tool)).properties ?? {}).filter((name) => !ours.includes(name));
        assert.ok(known.some((inputs) => names.every((name) => inputs.has(name))), `${tool}: no call takes all of ${names.join(", ")}`);
      }
    }
  });
});
