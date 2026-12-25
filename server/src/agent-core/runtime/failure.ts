import {
  APICallError,
  EmptyResponseBodyError,
  InvalidResponseDataError,
  JSONParseError,
  RetryError,
  StreamProviderError,
  TypeValidationError,
} from "ai";

import type { Failure, FailureReason } from "./types.ts";

const TOO_MANY_REQUESTS = 429;
const MAX_RETRY_AFTER_MS = 60_000;

/** An error with a known reason. Trying again may help unless `isRetryable` is false. */
export class AgentError extends Error {
  readonly reason: FailureReason;
  readonly isRetryable: boolean;

  constructor(reason: FailureReason, message: string, { isRetryable = true } = {}) {
    super(message);
    this.reason = reason;
    this.isRetryable = isRetryable;
  }
}

export interface ClassifiedFailure extends Failure {
  isRetryable: boolean;
  /** How long the provider asked us to wait. */
  retryAfterMs?: number;
}

export function classifyFailure(error: unknown): ClassifiedFailure {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  const message = errorMessage(cause);

  if (cause instanceof AgentError) {
    return { reason: cause.reason, message, isRetryable: cause.isRetryable };
  }
  if (APICallError.isInstance(cause) || StreamProviderError.isInstance(cause)) {
    if (!cause.isRetryable) return { reason: "internal", message, isRetryable: false };
    return {
      reason: cause.statusCode === TOO_MANY_REQUESTS ? "busy" : "unavailable",
      message,
      isRetryable: true,
      retryAfterMs: APICallError.isInstance(cause) ? retryAfter(cause.responseHeaders) : undefined,
    };
  }
  if (isBrokenAnswer(cause) || isLostConnection(cause)) {
    return { reason: "unavailable", message, isRetryable: true };
  }
  return { reason: "internal", message, isRetryable: false };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** An answer that ended early, or that something between us and the provider garbled. */
function isBrokenAnswer(error: unknown): boolean {
  return [EmptyResponseBodyError, InvalidResponseDataError, JSONParseError, TypeValidationError].some(
    (type) => type.isInstance(error),
  );
}

/** `fetch` reports a connection lost part way through as a TypeError that wraps the socket's error. */
function isLostConnection(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { cause } = error;
  return (
    error.name === "TimeoutError" ||
    (error instanceof TypeError && cause instanceof Error && "code" in cause)
  );
}

function retryAfter(headers: Record<string, string> | undefined): number | undefined {
  const milliseconds = Number.parseFloat(headers?.["retry-after-ms"] ?? "");
  const seconds = Number.parseFloat(headers?.["retry-after"] ?? "");
  const delay = Number.isNaN(milliseconds) ? seconds * 1000 : milliseconds;
  return delay >= 0 && delay <= MAX_RETRY_AFTER_MS ? delay : undefined;
}
