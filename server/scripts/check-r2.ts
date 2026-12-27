import "dotenv/config";

import { randomBytes, randomUUID } from "node:crypto";

import { openBucket } from "../src/files/bucket.ts";

/** Puts a file of 3 MB into the bucket of the R2_ settings, reads it, deletes it, and leaves nothing behind. */
const bucket = openBucket();
if (!bucket) throw new Error("Set the R2_ settings in .env");

const key = `check/${randomUUID()}`;
const bytes = randomBytes(3 * 1024 * 1024);
await bucket.put(key, bytes);
const kept = await bucket.get(key);
await bucket.delete(key);
const left = await bucket.get(key);

const problems = [
  ...(kept?.equals(bytes) ? [] : ["It did not give back what was put in."]),
  ...(left === null ? [] : ["A deleted file is still there."]),
];
console.log(problems.length === 0 ? "The bucket takes, gives back and deletes files." : problems.join("\n"));
process.exit(problems.length === 0 ? 0 : 1);
