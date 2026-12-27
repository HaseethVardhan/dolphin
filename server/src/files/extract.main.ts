import { writeFileSync } from "node:fs";

import { extract, type Extracted, type ReadableKind } from "./extract.ts";
import { DAMAGED } from "./file-contents.ts";

/**
 * All that runs in the process that opens one file, see `takeApart`: the file comes in, and its words go out. A build
 * makes `dist/extract.mjs` of it. To try one: `node dist/extract.mjs pdf < file.pdf`.
 */

try {
  // When memory runs out, Linux ends this process first, and not the server.
  writeFileSync("/proc/self/oom_score_adj", "1000");
} catch {
  // Only Linux has it.
}

// Only the answer goes out there.
console.log = console.error;

const say = (found: Extracted) => process.stdout.write(JSON.stringify(found), () => process.exit(0));
// Whatever goes wrong from here on is about the file, also when what reads it just stops.
process.on("uncaughtException", () => say({ problem: DAMAGED }));
process.on("beforeExit", () => say({ problem: DAMAGED }));
// Of one part of a file, perhaps. The rest can still be read.
process.on("unhandledRejection", () => {});

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk);
void extract(process.argv[2] as ReadableKind, Buffer.concat(chunks)).then(say);
