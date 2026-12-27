import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { listen } from "./model-server.ts";

/** Stands in for Supabase, and signs tokens that the server accepts. */
export async function startSignIn() {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "ES256" };
  /** What was asked with the secret key. While `isDown`, nobody's sign-in can be deleted. */
  const admin = { isDown: false, requests: [] as { path: string; key: string | undefined }[] };
  const { url, stop } = await listen(({ method, url: path = "", headers }, response) => {
    response.setHeader("content-type", "application/json");
    if (method === "DELETE") {
      admin.requests.push({ path, key: headers.authorization });
      response.statusCode = admin.isDown ? 500 : 200;
      return void response.end("{}");
    }
    response.end(JSON.stringify({ keys: [jwk] }));
  });
  process.env.SUPABASE_URL = url;

  const signToken = (userId: string, lasts = "5m") =>
    new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setSubject(userId)
      .setIssuer(`${url}/auth/v1`)
      .setAudience("authenticated")
      .setExpirationTime(lasts)
      .sign(privateKey);
  return { signToken, admin, stop };
}
