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
/** How providers say it. There is no status or code that they share. */
const TOO_LONG = /context (?:window|length)|too many (?:input |prompt )?tokens|(?:prompt|input) is too long/i;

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
  /** What the provider answered with. */
  statusCode?: number;
}

export function classifyFailure(error: unknown): ClassifiedFailure {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  const message = errorMessage(cause);

  if (cause instanceof AgentError) {
    return { reason: cause.reason, message, isRetryable: cause.isRetryable };
  }
  if (APICallError.isInstance(cause) || StreamProviderError.isInstance(cause)) {
    const { statusCode } = cause;
    if (!cause.isRetryable) return { reason: "internal", message, isRetryable: false, statusCode };
    return {
      reason: statusCode === TOO_MANY_REQUESTS ? "busy" : "unavailable",
      message,
      isRetryable: true,
      statusCode,
      retryAfterMs: APICallError.isInstance(cause) ? retryAfter(cause.responseHeaders) : undefined,
    };
  }
  // The message of a broken answer quotes it, and what the model says to a user stays out of the logs.
  if (isBrokenAnswer(cause)) return { reason: "unavailable", message: cause.name, isRetryable: true };
  if (isLostConnection(cause)) return { reason: "unavailable", message, isRetryable: true };
  return { reason: "internal", message, isRetryable: false };
}

/** The model was sent more than it can read. The same request again would fail again. */
export function isTooLong(error: unknown): boolean {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  if (!APICallError.isInstance(cause) && !StreamProviderError.isInstance(cause)) return false;
  return !cause.isRetryable && TOO_LONG.test(cause.message);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** An answer that ended early, or that something between us and the provider garbled. */
function isBrokenAnswer(error: unknown): error is Error {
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
  const later = headers?.["retry-after"] ?? "";
  // It is a number of seconds, or a date.
  const seconds = /^\s*[\d.]+\s*$/.test(later) ? Number(later) * 1000 : Date.parse(later) - Date.now();
  const delay = Number.isNaN(milliseconds) ? seconds : milliseconds;
  return Number.isNaN(delay) ? undefined : Math.min(Math.max(delay, 0), MAX_RETRY_AFTER_MS);
}
