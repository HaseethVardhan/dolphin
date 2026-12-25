import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { ExecutionContext } from "@nestjs/common";
import {
  InternalServerErrorException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from "jose";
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

describe("SupabaseAuthGuard", () => {
  it("rejects missing Authorization header with 401", async () => {
    const guard = new SupabaseAuthGuard();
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
      const guard = new SupabaseAuthGuard();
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
});
