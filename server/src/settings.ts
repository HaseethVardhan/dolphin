const REQUIRED = ["SUPABASE_URL", "LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"];
/** What Dolphin cannot do without them. */
const OPTIONAL = {
  "web search": ["EXA_API_KEY"],
  "connected apps": ["COMPOSIO_API_KEY", "WEB_APP_URL"],
  "files outside the database": ["R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"],
  "notifications in browsers": ["WEB_PUSH_PUBLIC_KEY", "WEB_PUSH_PRIVATE_KEY"],
  "deleting an account": ["SUPABASE_SECRET_KEY"],
};
const HERE = ["localhost", "127.0.0.1", "[::1]"];
/** With these `pg` encrypts and checks who answers. It takes all of them for the same, and we ask for the last one. */
const SAFE_SSL_MODES = ["prefer", "require", "verify-ca", "verify-full"];

type Settings = Record<string, string | undefined>;

/**
 * Throws when Dolphin cannot work with these settings, so that nobody finds out later. Gives what it will do without. It
 * names the settings, and never says what is in them.
 */
export function checkSettings(settings: Settings = process.env): string[] {
  const isMissing = (name: string) => !settings[name]?.trim();
  const missing = REQUIRED.filter(isMissing);
  if (missing.length > 0) throw new Error(`Set ${missing.join(", ")}. See server/.env.example.`);
  if (settings.NODE_ENV === "development") return [];

  if (!isMissing("DATABASE_URL") && !isEncrypted(settings.DATABASE_URL)) {
    throw new Error("Put sslmode=verify-full into DATABASE_URL. Without it, what users write goes to the database for all to read.");
  }
  return Object.entries(OPTIONAL).flatMap(([what, names]) => {
    const without = names.filter(isMissing);
    return without.length > 0 ? [`No ${what}: ${without.join(", ")} not set`] : [];
  });
}

/** `pg` says nothing when it does not encrypt, and Supabase takes that by default. */
function isEncrypted(address = ""): boolean {
  if (!URL.canParse(address)) return false;
  const { hostname, searchParams } = new URL(address);
  if (HERE.includes(hostname)) return true;
  return SAFE_SSL_MODES.includes(searchParams.get("sslmode") ?? "") && !searchParams.has("uselibpqcompat");
}
