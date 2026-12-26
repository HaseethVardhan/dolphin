import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { listen } from "./model-server.ts";

/** Stands in for Supabase, and signs tokens that the server accepts. */
export async function startSignIn() {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "ES256" };
  const { url, stop } = await listen((_request, response) => {
    response.setHeader("content-type", "application/json");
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
  return { signToken, stop };
}
