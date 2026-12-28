import { SqlConnectionError, SqlQueryError } from "@prisma/orm-family-sql/errors";

/** Goes through what caused an error, because a transaction wraps what went wrong in it. */
export function sqlErrorIn(error: unknown): SqlConnectionError | SqlQueryError | null {
  let at = error;
  for (let depth = 0; at instanceof Error && depth < 5; depth += 1) {
    if (SqlConnectionError.is(at) || SqlQueryError.is(at)) return at;
    at = at.cause;
  }
  return null;
}

/**
 * An error as it may stand in the log. Postgres repeats the value that it could not take, and so does whatever could not
 * read a date or JSON. That can be what somebody wrote, so of those only the kind is told.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const sql = sqlErrorIn(error);
  if (sql && SqlQueryError.is(sql)) {
    return [sql.name, sql.sqlState, sql.table, sql.constraint].filter(Boolean).join(" ");
  }
  if (sql) return `${sql.name} ${sql.message}`;
  const { code } = error as { code?: unknown };
  const kind = typeof code === "string" ? `${error.name} ${code}` : error.name;
  const repeatsInput = error instanceof SyntaxError || error instanceof RangeError;
  return repeatsInput || !error.message ? kind : `${kind}: ${error.message}`;
}

/** Where it happened. A stack begins with the message, which `describeError` has looked at already. */
export function placeOf(error: unknown): string | undefined {
  const lines = error instanceof Error ? (error.stack ?? "").split("\n") : [];
  return lines.filter((line) => /^\s+at /.test(line)).join("\n") || undefined;
}
