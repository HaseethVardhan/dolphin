import { ConnectorError } from "../connector-error.ts";

type Input = Record<string, unknown>;

/** Whether a branch is there. A commit to one that is not would go to the main branch without a word. */
export async function hasBranch(listCommits: (input: Input) => Promise<unknown>, { owner, repo, branch }: Input): Promise<boolean> {
  try {
    await listCommits({ owner, repo, sha: branch, per_page: 1 });
    return true;
  } catch (error) {
    if (!(error instanceof ConnectorError) || error.reason !== "invalid") throw error;
    // A repository without a commit has no branch, and the first commit makes it.
    return /is empty/i.test(error.message);
  }
}

export function noSuchBranch(branch: string): ConnectorError {
  return new ConnectorError("invalid", `There is no branch "${branch}", so nothing was committed. Set isNewBranch when the user wants a new one.`);
}

/** The newest commit in a list of them, however Composio wraps it. */
export function firstShaIn(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const { sha } = value as Input;
  if (typeof sha === "string") return sha;
  for (const inside of Object.values(value)) {
    const found = firstShaIn(inside);
    if (found) return found;
  }
  return null;
}

/** Shorter words can look like Base64 by chance. */
const LEAST_PACKED = 16;

/** What a file will say. Now and then a model gives it in Base64, which nobody can read on a card. */
export function plainContentOf(content: string): string {
  const packed = content.replace(/\s+/g, "");
  if (packed.length < LEAST_PACKED || packed.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(packed)) return content;
  const bytes = Buffer.from(packed, "base64");
  const text = bytes.toString("utf8");
  return Buffer.from(text).equals(bytes) && !/(?![\t\n\r])\p{Cc}/u.test(text) ? text : content;
}
