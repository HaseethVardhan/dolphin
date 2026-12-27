import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  createRemoteJWKSet,
  decodeProtectedHeader,
  errors,
  type JWTPayload,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from "./decorators/current-user.decorator.ts";
import { LockedOut } from "./locked-out.ts";

/** What Supabase signs with. The keys say it too, but a token never gets to choose. */
const ALGORITHMS = ["ES256", "RS256", "EdDSA"];
const RENEW_KEYS_EVERY_MS = 10 * 60_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface SupabaseJwtConfig {
  supabaseUrl: string;
  jwks?: JWTVerifyGetKey;
  audience?: string;
}

export function normalizeSupabaseUrl(rawUrl: string | undefined): string {
  const trimmed = (rawUrl ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new InternalServerErrorException(
      "Missing SUPABASE_URL environment variable. Set SUPABASE_URL in server/.env to enable JWT verification.",
    );
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("Unsupported protocol");
    }
  } catch {
    throw new InternalServerErrorException(
      "Invalid SUPABASE_URL environment variable. Expected an http(s) URL such as https://<project-ref>.supabase.co.",
    );
  }
  return trimmed;
}

export function getSupabaseIssuer(supabaseUrl: string): string {
  return `${supabaseUrl}/auth/v1`;
}

export function getSupabaseJwksUrl(supabaseUrl: string): URL {
  return new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`);
}

export function extractBearerToken(
  authorizationHeader: string | string[] | undefined,
): string | null {
  const header = Array.isArray(authorizationHeader)
    ? authorizationHeader[0]
    : authorizationHeader;
  if (!header) {
    return null;
  }

  const [scheme, ...rest] = header.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== "bearer" || rest.length !== 1) {
    return null;
  }

  const token = rest[0].trim();
  return token.length > 0 ? token : null;
}

function isSigningKeyFailure(error: unknown): boolean {
  return (
    !(error instanceof errors.JOSEError) ||
    error instanceof errors.JWKSTimeout ||
    error instanceof errors.JWKSInvalid ||
    error.code === errors.JOSEError.code
  );
}

export async function verifySupabaseAccessToken(
  token: string,
  config: SupabaseJwtConfig,
): Promise<AuthenticatedUser> {
  const supabaseUrl = normalizeSupabaseUrl(config.supabaseUrl);
  const issuer = getSupabaseIssuer(supabaseUrl);
  const audience = config.audience ?? "authenticated";

  let alg: string | undefined;
  try {
    const header = decodeProtectedHeader(token);
    alg = header.alg;
  } catch {
    throw new UnauthorizedException("Invalid authentication token.");
  }

  if (typeof alg === "string" && alg.startsWith("HS")) {
    throw new UnauthorizedException(
      `Unsupported symmetric JWT algorithm (${alg}). Configure asymmetric JWT Signing Keys in Supabase Auth (see AUTH_SETUP.md).`,
    );
  }

  const jwks = config.jwks ?? createRemoteJWKSet(getSupabaseJwksUrl(supabaseUrl));

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience,
      algorithms: ALGORITHMS,
      requiredClaims: ["exp"],
    });

    if (typeof payload.sub !== "string" || !UUID.test(payload.sub)) {
      throw new UnauthorizedException("Invalid authentication token subject.");
    }
    if (!isOfOurUser(payload)) {
      throw new UnauthorizedException("This sign-in is not for Dolphin.");
    }

    const email = typeof payload.email === "string" ? payload.email : null;

    return {
      id: payload.sub,
      email,
    };
  } catch (error) {
    if (error instanceof UnauthorizedException) {
      throw error;
    }
    if (isSigningKeyFailure(error)) {
      throw new ServiceUnavailableException("Could not reach Supabase to verify the token.");
    }
    throw new UnauthorizedException("Invalid or expired authentication token.");
  }
}

/**
 * Supabase signs more than the sign-ins of our users. Anyone can become an anonymous user as often as they like, so no
 * limit would hold, and `client_id` is another app that somebody signed in to with their account here.
 */
function isOfOurUser({ is_anonymous, client_id, role }: JWTPayload): boolean {
  return is_anonymous !== true && client_id === undefined && (role === undefined || role === "authenticated");
}

type Keys = ReturnType<typeof createRemoteJWKSet>;

/** The one place that says who somebody is, for requests and for calls. */
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly logger = new Logger(SupabaseAuthGuard.name);
  private keys: { supabaseUrl: string; set: Keys; renewedAt: number } | null = null;

  constructor(@Inject(LockedOut) private readonly lockedOut: Pick<LockedOut, "whyOf">) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    // The gate has asked already, before anything of the request was read.
    request.user ??= await this.userOf(request.headers.authorization);
    return true;
  }

  /** Who sent a request with this header. Throws when it is nobody, or somebody who may not come in. */
  async userOf(authorizationHeader: string | string[] | undefined): Promise<AuthenticatedUser> {
    const token = extractBearerToken(authorizationHeader);
    if (!token) throw new UnauthorizedException("Missing Bearer authentication token.");
    return this.verify(token);
  }

  /** The same for what does not come with a header, such as the first message of a voice call. */
  async verify(token: string): Promise<AuthenticatedUser> {
    const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
    const user = await verifySupabaseAccessToken(token, { supabaseUrl, jwks: this.keysOf(supabaseUrl) });

    switch (this.lockedOut.whyOf(user.id)) {
      case "blocked":
        throw new ForbiddenException({
          statusCode: 403,
          code: "blocked",
          message: "This account cannot use Dolphin any more.",
        });
      case "deleted":
        throw new UnauthorizedException("This account was deleted.");
    }
    return user;
  }

  /**
   * A key that was good stays good while Supabase does not answer, or nobody could use Dolphin then. So they are never too
   * old, and are renewed on the side: one that Supabase takes back is gone here within ten minutes. A key that we do not
   * know makes jose look at once, though not more often than every 30 seconds.
   */
  private keysOf(supabaseUrl: string): Keys {
    if (this.keys?.supabaseUrl !== supabaseUrl) {
      const set = createRemoteJWKSet(getSupabaseJwksUrl(supabaseUrl), { cacheMaxAge: Number.POSITIVE_INFINITY });
      this.keys = { supabaseUrl, set, renewedAt: Date.now() };
    } else if (Date.now() - this.keys.renewedAt >= RENEW_KEYS_EVERY_MS) {
      this.keys.renewedAt = Date.now();
      this.keys.set
        .reload()
        .catch((error: unknown) => this.logger.warn(`Could not renew the keys for signing in: ${String(error)}`));
    }
    return this.keys.set;
  }
}
