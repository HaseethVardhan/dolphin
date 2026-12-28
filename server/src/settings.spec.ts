import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkSettings } from "./settings.ts";

const NEEDED = {
  SUPABASE_URL: "https://example.supabase.co",
  LLM_BASE_URL: "https://model.example/v1",
  LLM_API_KEY: "key-of-the-model",
  LLM_MODEL: "a-model",
};
const SAFE = "postgresql://dolphin:very-secret@db.example:5432/postgres?sslmode=verify-full";

describe("checkSettings", () => {
  it("names all that is missing, and nothing that is in the others", () => {
    const settings = { ...NEEDED, SUPABASE_URL: " ", LLM_MODEL: undefined };
    assert.throws(() => checkSettings(settings), (error: Error) => {
      assert.match(error.message, /SUPABASE_URL, LLM_MODEL/);
      assert.doesNotMatch(error.message, /key-of-the-model|LLM_API_KEY/);
      return true;
    });
  });

  it("says what Dolphin will do without, but not while we develop", () => {
    const missing = checkSettings({ ...NEEDED, DATABASE_URL: SAFE, COMPOSIO_API_KEY: "x" }).join("\n");
    assert.match(missing, /web search: EXA_API_KEY/);
    assert.match(missing, /connected apps: WEB_APP_URL/);
    assert.deepEqual(checkSettings({ ...NEEDED, NODE_ENV: "development", DATABASE_URL: "postgresql://db.example/x" }), []);
  });

  it("wants an encrypted line to a database that is somewhere else", () => {
    const check = (url: string) => () => checkSettings({ ...NEEDED, DATABASE_URL: url });
    for (const query of ["", "?sslmode=disable", "?sslmode=no-verify", "?uselibpqcompat=true&sslmode=require"]) {
      assert.throws(check(`postgresql://dolphin:very-secret@db.example/postgres${query}`), (error: Error) => {
        assert.match(error.message, /sslmode=verify-full/);
        assert.doesNotMatch(error.message, /very-secret|db\.example/);
        return true;
      });
    }
    for (const url of [SAFE, SAFE.replace("verify-full", "require"), "postgresql://localhost:5432/dolphin"]) {
      assert.doesNotThrow(check(url));
    }
  });
});
