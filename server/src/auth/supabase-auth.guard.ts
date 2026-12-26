import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  createRemoteJWKSet,
  decodeProtectedHeader,
  errors,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from "./decorators/current-user.decorator.ts";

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
    });

    if (typeof payload.sub !== "string" || payload.sub.trim().length === 0) {
      throw new UnauthorizedException("Invalid authentication token subject.");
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

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private cachedSupabaseUrl: string | null = null;
  private cachedJwks: JWTVerifyGetKey | null = null;

  private getJwks(supabaseUrl: string): JWTVerifyGetKey {
    if (this.cachedJwks && this.cachedSupabaseUrl === supabaseUrl) {
      return this.cachedJwks;
    }

    this.cachedSupabaseUrl = supabaseUrl;
    this.cachedJwks = createRemoteJWKSet(getSupabaseJwksUrl(supabaseUrl));
    return this.cachedJwks;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);

    if (!token) {
      throw new UnauthorizedException("Missing Bearer authentication token.");
    }

    request.user = await this.verify(token);

    return true;
  }

  /** For what does not come with a header, such as the first message of a voice call. */
  async verify(token: string): Promise<AuthenticatedUser> {
    const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
    return verifySupabaseAccessToken(token, { supabaseUrl, jwks: this.getJwks(supabaseUrl) });
  }
}
