import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { AgentError } from "../agent-core/index.ts";
import type { Extracted, ReadableKind } from "./extract.ts";
import { TOO_MUCH } from "./file-contents.ts";
import { Room } from "./room.ts";

/** Hardly any file takes a second. One that takes this long never ends. */
const LONGEST_MS = 20_000;
const MOST_HEAP_MB = 256;
/** Each keeps a processor busy, and replies and calls need one too. */
const processes = new Room(2, 1);

/** `tsx` runs the source, and a build puts the program beside the server. */
const isSource = import.meta.url.endsWith(".ts");
const PROGRAM = fileURLToPath(new URL(isSource ? "./extract.main.ts" : "./extract.mjs", import.meta.url));
const NODE_OPTIONS = [...(isSource ? process.execArgv : []), `--max-old-space-size=${MOST_HEAP_MB}`];

/**
 * Takes the words out of a file in a process of its own, which may run out of memory or never end. In this one, such a
 * file would take all replies and calls with it. Throws only when it is worth trying again.
 */
export async function takeApart(userId: string, kind: ReadableKind, bytes: Buffer, signal: AbortSignal): Promise<Extracted> {
  const leave = await processes.enter(userId, 1, signal);
  try {
    return await run(kind, bytes, signal);
  } finally {
    leave();
  }
}

function run(kind: ReadableKind, bytes: Buffer, signal: AbortSignal): Promise<Extracted> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...NODE_OPTIONS, PROGRAM, kind], {
      stdio: ["pipe", "pipe", "ignore"],
      // A file that gets the better of what reads it finds no keys there.
      env: {},
      signal,
      timeout: LONGEST_MS,
      killSignal: "SIGKILL",
    });
    let found = "";
    child.stdout.setEncoding("utf8").on("data", (more: string) => (found += more));
    // It can be gone before it has read all of the file.
    child.stdin.on("error", () => {});
    child.stdin.end(bytes);
    child.on("error", (error) => reject(signal.aborted ? error : new AgentError("unavailable", `A file could not be opened: ${error.message}`)));
    child.on("close", (code, killedBy) => {
      if (signal.aborted) return reject(signal.reason);
      if (killedBy) return resolve({ problem: TOO_MUCH });
      try {
        resolve(JSON.parse(found));
      } catch {
        // The file has no part in this, so it must not count as one that cannot be read.
        reject(new AgentError("unavailable", `The program that opens files ended with ${code} and said nothing`));
      }
    });
  });
}
