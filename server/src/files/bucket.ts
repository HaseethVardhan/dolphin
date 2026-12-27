import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import type { Readable } from "node:stream";

import { AgentError } from "../agent-core/index.ts";

/** With all tries. Whoever deletes a file waits longer than this, so that nothing arrives after it. */
export const LONGEST_REQUEST_MS = 60_000;
/** On a line that says nothing for this long, a request is tried again, and a file that nobody takes is given up. */
export const SILENT_MS = 30_000;
/** Each file that goes out keeps one until its reader has it. */
const MOST_CONNECTIONS = 100;
const SETTINGS = ["R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;

/**
 * A private bucket at Cloudflare R2, which speaks S3. Only this server has its keys, so every file goes through
 * the server, which knows whose it is. Every failure can be tried again.
 */
export class Bucket {
  private readonly client: S3Client;
  private readonly name: string;

  constructor(settings: Record<(typeof SETTINGS)[number], string>) {
    this.name = settings.R2_BUCKET;
    this.client = new S3Client({
      region: "auto",
      endpoint: settings.R2_ENDPOINT,
      credentials: { accessKeyId: settings.R2_ACCESS_KEY_ID, secretAccessKey: settings.R2_SECRET_ACCESS_KEY },
      forcePathStyle: true,
      // R2 does not know all the checksums that the client would add. It does check the MD5 of what we send.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      // It would wait for R2 to agree before it sends a file of 2 MB or more. Ours are small enough to just send.
      expectContinueHeader: false,
      requestHandler: { connectionTimeout: 5_000, socketTimeout: SILENT_MS, httpsAgent: { maxSockets: MOST_CONNECTIONS } },
    });
  }

  async put(key: string, bytes: Buffer, signal?: AbortSignal): Promise<void> {
    const ContentMD5 = createHash("md5").update(bytes).digest("base64");
    await this.ask("take", (abortSignal) =>
      this.client.send(new PutObjectCommand({ Bucket: this.name, Key: key, Body: bytes, ContentMD5 }), { abortSignal }),
      signal,
    );
  }

  /** Null when it has no such file. */
  get(key: string): Promise<Buffer | null> {
    return this.ask("give", async (abortSignal) => {
      const body = await this.bodyOf(key, abortSignal);
      return body && asBuffer(await body.transformToByteArray());
    });
  }

  /** The same as it comes, for whoever passes it on. It has to be read or destroyed. */
  open(key: string): Promise<Readable | null> {
    return this.ask("give", async (abortSignal) => (await this.bodyOf(key, abortSignal)) as Readable | null);
  }

  private async bodyOf(key: string, abortSignal: AbortSignal) {
    try {
      const { Body } = await this.client.send(new GetObjectCommand({ Bucket: this.name, Key: key }), { abortSignal });
      return Body ?? null;
    } catch (error) {
      // Not when the whole bucket is missing, which would make every file look deleted.
      if (error instanceof Error && error.name === "NoSuchKey") return null;
      throw error;
    }
  }

  /** Does nothing when it is not there. */
  async delete(key: string, signal?: AbortSignal): Promise<void> {
    await this.ask("delete", (abortSignal) =>
      this.client.send(new DeleteObjectCommand({ Bucket: this.name, Key: key }), { abortSignal }),
      signal,
    );
  }

  private async ask<T>(what: string, request: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    const patience = new AbortController();
    const timer = setTimeout(() => patience.abort(), LONGEST_REQUEST_MS);
    try {
      return await request(signal ? AbortSignal.any([signal, patience.signal]) : patience.signal);
    } catch (error) {
      throw new AgentError("unavailable", `The bucket did not ${what} a file: ${String(error)}`);
    } finally {
      // A file that is passed on may take longer, as long as it moves.
      clearTimeout(timer);
    }
  }
}

/** The same memory, because a file can have 20 MB. */
export function asBuffer({ buffer, byteOffset, byteLength }: Uint8Array): Buffer {
  return Buffer.from(buffer, byteOffset, byteLength);
}

/** Null when none is set up. Then files stay in Postgres. */
export function openBucket(): Bucket | null {
  const settings = Object.fromEntries(SETTINGS.map((name) => [name, (process.env[name] ?? "").trim()]));
  const missing = SETTINGS.filter((name) => !settings[name]);
  if (missing.length === SETTINGS.length) return null;
  // Or the files would go to Postgres, and nobody would notice.
  if (missing.length > 0) throw new Error(`Set ${missing.join(", ")} too, or none of ${SETTINGS.join(", ")}.`);
  // The dashboard also shows it with the name of the bucket, and then every file would get another key.
  if (new URL(settings.R2_ENDPOINT ?? "").pathname !== "/") throw new Error("R2_ENDPOINT must end after the host, without the name of the bucket.");
  return new Bucket(settings as Record<(typeof SETTINGS)[number], string>);
}
