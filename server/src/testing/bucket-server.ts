import { createHash } from "node:crypto";

import { listen } from "./model-server.ts";

/** A bucket that answers as Cloudflare R2 does, and what is in it. Points the server that starts next at it. */
export async function startBucket() {
  const files = new Map<string, Buffer>();
  const state = { isDown: false, beforePut: async () => {}, beforeRest: async () => {} };
  const { url, stop } = await listen(async (request, response) => {
    const refuse = (status: number, code: string) => {
      response.writeHead(status, { "content-type": "application/xml" });
      response.end(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`);
    };
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const { pathname } = new URL(request.url ?? "", "http://bucket");
    const [, bucket, ...rest] = pathname.split("/");
    const key = rest.join("/");
    if (state.isDown) return refuse(503, "ServiceUnavailable");
    if (!request.headers.authorization?.startsWith("AWS4-HMAC-SHA256 Credential=key/")) return refuse(403, "AccessDenied");
    if (bucket !== "files") return refuse(404, "NoSuchBucket");
    if (request.method === "PUT") {
      if (request.headers["content-md5"] !== createHash("md5").update(body).digest("base64")) return refuse(400, "BadDigest");
      await state.beforePut();
      files.set(key, body);
      response.end();
    } else if (request.method === "GET") {
      const file = files.get(key);
      if (!file) return refuse(404, "NoSuchKey");
      response.write(file.subarray(0, 1_000));
      await state.beforeRest();
      response.end(file.subarray(1_000));
    } else {
      files.delete(key);
      response.writeHead(204).end();
    }
  });
  Object.assign(process.env, { R2_ENDPOINT: url, R2_BUCKET: "files", R2_ACCESS_KEY_ID: "key", R2_SECRET_ACCESS_KEY: "secret" });
  return { files, state, stop };
}
