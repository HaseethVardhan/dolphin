import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { before, describe, it } from "node:test";
import type { ExecutionContext } from "@nestjs/common";
import {
  type ForbiddenException,
  InternalServerErrorException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  SignJWT,
} from "jose";
import { startSignIn } from "../testing/sign-in.ts";
import type { AuthenticatedRequest } from "./decorators/current-user.decorator.ts";
import {
  extractBearerToken,
  getSupabaseIssuer,
  getSupabaseJwksUrl,
  normalizeSupabaseUrl,
  SupabaseAuthGuard,
  verifySupabaseAccessToken,
} from "./supabase-auth.guard.ts";

const TEST_SUPABASE_URL = "https://example.supabase.co";
const TEST_ISSUER = getSupabaseIssuer(TEST_SUPABASE_URL);

function createMockContext(request: AuthenticatedRequest): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe("Supabase auth helpers", () => {
  it("normalizes Supabase URL and rejects missing URL clearly", () => {
    assert.equal(
      normalizeSupabaseUrl("https://example.supabase.co///"),
      TEST_SUPABASE_URL,
    );
    assert.equal(
      getSupabaseJwksUrl(TEST_SUPABASE_URL).toString(),
      "https://example.supabase.co/auth/v1/.well-known/jwks.json",
    );
    assert.throws(
      () => normalizeSupabaseUrl(""),
      InternalServerErrorException,
    );
    assert.throws(
      () => normalizeSupabaseUrl("not-a-url"),
      InternalServerErrorException,
    );
    assert.throws(
      () => normalizeSupabaseUrl("ftp://example.supabase.co"),
      InternalServerErrorException,
    );
  });

  it("extracts Bearer tokens strictly", () => {
    assert.equal(extractBearerToken("Bearer abc.def.ghi"), "abc.def.ghi");
    assert.equal(extractBearerToken("bearer abc.def.ghi"), "abc.def.ghi");
    assert.equal(extractBearerToken(undefined), null);
    assert.equal(extractBearerToken("Basic abc"), null);
    assert.equal(extractBearerToken("Bearer"), null);
    assert.equal(extractBearerToken("Bearer a b"), null);
  });
});

describe("verifySupabaseAccessToken", () => {
  it("verifies a valid asymmetric ES256 token via JWKS", async () => {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-es256-key";
    jwk.use = "sig";
    const jwks = createLocalJWKSet({ keys: [jwk] });

    const token = await new SignJWT({ email: "user@example.com" })
      .setProtectedHeader({ alg: "ES256", kid: "test-es256-key" })
      .setSubject("11111111-1111-1111-1111-111111111111")
      .setIssuer(TEST_ISSUER)
      .setAudience("authenticated")
      .setExpirationTime("5m")
      .sign(privateKey);

    const user = await verifySupabaseAccessToken(token, {
      supabaseUrl: TEST_SUPABASE_URL,
      jwks,
    });

    assert.deepEqual(user, {
      id: "11111111-1111-1111-1111-111111111111",
      email: "user@example.com",
    });
  });

  it("verifies a valid asymmetric RS256 token via JWKS without assuming ES256", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-rs256-key";
    jwk.use = "sig";
    const jwks = createLocalJWKSet({ keys: [jwk] });

    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "test-rs256-key" })
      .setSubject("22222222-2222-2222-2222-222222222222")
      .setIssuer(TEST_ISSUER)
      .setAudience("authenticated")
      .setExpirationTime("5m")
      .sign(privateKey);

    const user = await verifySupabaseAccessToken(token, {
      supabaseUrl: TEST_SUPABASE_URL,
      jwks,
    });

    assert.deepEqual(user, {
      id: "22222222-2222-2222-2222-222222222222",
      email: null,
    });
  });

  it("rejects expired tokens, wrong issuer, wrong audience, and bad signatures", async () => {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const { privateKey: otherKey } = await generateKeyPair("ES256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-key";
    const jwks = createLocalJWKSet({ keys: [jwk] });

    const expiredToken = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setSubject("user-1")
      .setIssuer(TEST_ISSUER)
      .setAudience("authenticated")
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(privateKey);

    await assert.rejects(
      () =>
        verifySupabaseAccessToken(expiredToken, {
          supabaseUrl: TEST_SUPABASE_URL,
          jwks,
        }),
      UnauthorizedException,
    );

    const wrongIssuerToken = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setSubject("user-1")
      .setIssuer("https://other.supabase.co/auth/v1")
      .setAudience("authenticated")
      .setExpirationTime("5m")
      .sign(privateKey);

    await assert.rejects(
      () =>
        verifySupabaseAccessToken(wrongIssuerToken, {
          supabaseUrl: TEST_SUPABASE_URL,
          jwks,
        }),
      UnauthorizedException,
    );

    const wrongAudienceToken = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setSubject("user-1")
      .setIssuer(TEST_ISSUER)
      .setAudience("anon")
      .setExpirationTime("5m")
      .sign(privateKey);

    await assert.rejects(
      () =>
        verifySupabaseAccessToken(wrongAudienceToken, {
          supabaseUrl: TEST_SUPABASE_URL,
          jwks,
        }),
      UnauthorizedException,
    );

    const wrongSignatureToken = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setSubject("user-1")
      .setIssuer(TEST_ISSUER)
      .setAudience("authenticated")
      .setExpirationTime("5m")
      .sign(otherKey);

    await assert.rejects(
      () =>
        verifySupabaseAccessToken(wrongSignatureToken, {
          supabaseUrl: TEST_SUPABASE_URL,
          jwks,
        }),
      UnauthorizedException,
    );
  });

  it("reports an outage, not a bad token, when the signing keys cannot be loaded", async () => {
    const { privateKey } = await generateKeyPair("ES256");
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setSubject("user-1")
      .setExpirationTime("5m")
      .sign(privateKey);

    const failing = createServer((_request, response) => {
      response.writeHead(503).end();
    });
    await new Promise<void>((resolve) => failing.listen(0, "127.0.0.1", resolve));
    const supabaseUrl = `http://127.0.0.1:${(failing.address() as AddressInfo).port}`;
    const verify = () => verifySupabaseAccessToken(token, { supabaseUrl });

    await assert.rejects(verify, ServiceUnavailableException);
    failing.closeAllConnections();
    await new Promise((resolve) => failing.close(resolve));
    await assert.rejects(verify, ServiceUnavailableException);
  });

  it("rejects a token signed by an unknown key", async () => {
    const { privateKey } = await generateKeyPair("ES256");
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "unknown-key" })
      .setSubject("user-1")
      .setExpirationTime("5m")
      .sign(privateKey);

    await assert.rejects(
      () =>
        verifySupabaseAccessToken(token, {
          supabaseUrl: TEST_SUPABASE_URL,
          jwks: createLocalJWKSet({ keys: [] }),
        }),
      UnauthorizedException,
    );
  });

  it("rejects a token whose algorithm is not text", async () => {
    const header = Buffer.from(JSON.stringify({ alg: 5 })).toString("base64url");

    await assert.rejects(
      () =>
        verifySupabaseAccessToken(`${header}.e30.x`, {
          supabaseUrl: TEST_SUPABASE_URL,
          jwks: createLocalJWKSet({ keys: [] }),
        }),
      UnauthorizedException,
    );
  });

  it("rejects legacy symmetric HS256 tokens explicitly", async () => {
    const secret = new TextEncoder().encode("test-secret-key-not-used-in-prod");
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-1")
      .setIssuer(TEST_ISSUER)
      .setAudience("authenticated")
      .setExpirationTime("5m")
      .sign(secret);

    await assert.rejects(
      () =>
        verifySupabaseAccessToken(token, {
          supabaseUrl: TEST_SUPABASE_URL,
          jwks: createLocalJWKSet({ keys: [] }),
        }),
      (error: unknown) =>
        error instanceof UnauthorizedException &&
        error.message.includes("HS256"),
    );
  });
});

describe("who counts as a user of Dolphin", () => {
  const id = "33333333-3333-4333-8333-333333333333";
  let verify: (claims: JWTPayload) => Promise<unknown>;

  before(async () => {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k", alg: "ES256" }] });
    const exp = Math.floor(Date.now() / 1000) + 300;
    verify = async (claims) => {
      const token = await new SignJWT({ sub: id, iss: TEST_ISSUER, aud: "authenticated", exp, ...claims })
        .setProtectedHeader({ alg: "ES256", kid: "k" })
        .sign(privateKey);
      return verifySupabaseAccessToken(token, { supabaseUrl: TEST_SUPABASE_URL, jwks });
    };
  });

  it("lets in who signed in with Supabase", async () => {
    const claims = { role: "authenticated", is_anonymous: false, email: "a@example.com" };
    assert.deepEqual(await verify(claims), { id, email: "a@example.com" });
  });

  for (const [who, claims] of Object.entries({
    "an anonymous user": { is_anonymous: true, role: "authenticated" },
    "another app that a user signed in to": { client_id: "other-app", role: "authenticated" },
    "another role": { role: "service_role" },
    "somebody without a proper id": { sub: "user-1" },
    "a token that never runs out": { exp: undefined },
  })) {
    it(`refuses ${who}`, () => assert.rejects(verify(claims), UnauthorizedException));
  }
});

describe("SupabaseAuthGuard", () => {
  const guard = new SupabaseAuthGuard({ whyOf: () => null });
  it("rejects missing Authorization header with 401", async () => {
    const request: AuthenticatedRequest = { headers: {} };

    await assert.rejects(
      () => guard.canActivate(createMockContext(request)),
      UnauthorizedException,
    );
  });

  it("throws clear configuration error when SUPABASE_URL is missing", async () => {
    const previousUrl = process.env.SUPABASE_URL;
    delete process.env.SUPABASE_URL;

    try {
      const request: AuthenticatedRequest = {
        headers: { authorization: "Bearer some.token.value" },
      };

      await assert.rejects(
        () => guard.canActivate(createMockContext(request)),
        InternalServerErrorException,
      );
    } finally {
      if (previousUrl !== undefined) {
        process.env.SUPABASE_URL = previousUrl;
      }
    }
  });

  it("does not ask again who it is when the gate knows", async () => {
    const request: AuthenticatedRequest = { headers: {}, user: { id: "u", email: null } };
    assert.equal(await guard.canActivate(createMockContext(request)), true);
  });

  it("keeps out who is blocked or deleted, although their token is good", async () => {
    const signIn = await startSignIn();
    const [blocked, deleted] = ["44444444-4444-4444-8444-444444444444", "55555555-5555-4555-8555-555555555555"];
    const strict = new SupabaseAuthGuard({
      whyOf: (id) => (id === blocked ? "blocked" : id === deleted ? "deleted" : null),
    });
    await assert.rejects(strict.verify(await signIn.signToken(blocked)), (error: ForbiddenException) => {
      assert.equal(error.getStatus(), 403);
      assert.equal((error.getResponse() as { code: string }).code, "blocked");
      return true;
    });
    await assert.rejects(strict.verify(await signIn.signToken(deleted)), UnauthorizedException);
    signIn.stop();
  });

  it("still knows good tokens when Supabase has been away for longer than the keys were fresh", async (test) => {
    const signIn = await startSignIn();
    const id = "66666666-6666-4666-8666-666666666666";
    const token = await signIn.signToken(id, "5h");
    const patient = new SupabaseAuthGuard({ whyOf: () => null });
    await patient.verify(token);

    signIn.stop();
    const realNow = Date.now;
    test.mock.method(Date, "now", () => realNow() + 60 * 60_000);
    assert.equal((await patient.verify(token)).id, id);
    assert.equal((await patient.verify(token)).id, id);
  });
});
