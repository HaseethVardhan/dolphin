import type { User } from '@supabase/supabase-js';

import { authorizedJson } from '@/lib/authorized-json';

/** The server allows the same. */
export const LONGEST_NAME = 40;

/** What Dolphin can call them, when they signed in with an account that says it. */
export function firstNameOf({ user_metadata: known }: User): string {
  const name: unknown = known.given_name ?? known.full_name ?? known.name;
  return typeof name === 'string' ? (name.trim().split(/\s+/)[0] ?? '').slice(0, LONGEST_NAME) : '';
}

/** Dolphin remembers it like anything else it was told, so it can be seen and deleted under Memory. */
export async function saveName(userId: string, name: string): Promise<void> {
  await authorizedJson(userId, '/memory/name', { method: 'PUT', body: { name } });
}
