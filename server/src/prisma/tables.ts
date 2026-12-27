import type { Pool } from "pg";

/** Whether the server can work with its tables, and who else can. */
export interface Tables {
  /** They answer as if they were empty, because this user of Postgres does not own them. See `@@rls` in the contract. */
  areHidden: boolean;
  /** Supabase lets everyone who has the public key of the app act as one of these two. */
  areOpen: boolean;
}

export async function lookAtTables(pool: Pool): Promise<Tables> {
  const { rows } = await pool.query<Tables>(`
    select row_security_active('public.chat_messages') as "areHidden",
      exists (
        select from pg_class c, pg_roles r
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
          and r.rolname in ('anon', 'authenticated') and has_table_privilege(r.oid, c.oid, 'select')
      ) as "areOpen"`);
  return rows[0] as Tables;
}
