/** What happened, and what to do about it. */
export interface Message {
  title: string;
  advice?: string;
}

/** For a request that failed. What went wrong is for the user to read, see `authorizedJson`. */
export function messageOf(title: string, cause: unknown): Message {
  return { title, advice: cause instanceof Error ? cause.message : undefined };
}
