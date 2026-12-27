import { normalizeSupabaseUrl } from "../auth/supabase-auth.guard.ts";

const LONGEST_MS = 15_000;

function secretKey(): string {
  return (process.env.SUPABASE_SECRET_KEY ?? "").trim();
}

/** Only with the secret key, which can do everything at Supabase and never leaves the server. */
export function canDeleteSignIns(): boolean {
  return secretKey() !== "";
}

/** Takes the sign-in of a user away at Supabase: their address, name and password. One that is gone already is fine. */
export async function deleteSignIn(userId: string): Promise<void> {
  const response = await fetch(`${normalizeSupabaseUrl(process.env.SUPABASE_URL)}/auth/v1/admin/users/${userId}`, {
    method: "DELETE",
    // As Supabase's own client sends it.
    headers: { apikey: secretKey(), authorization: `Bearer ${secretKey()}` },
    redirect: "error",
    signal: AbortSignal.timeout(LONGEST_MS),
  });
  const answer = await response.text();
  // A wrong address gives 404 too.
  if (response.ok || (response.status === 404 && answer.includes("user_not_found"))) return;
  throw new Error(`Supabase answered with status ${response.status}`);
}
