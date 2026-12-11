/** Same answer for every address, so the form never reveals which accounts exist. */
export const RESET_SENT = "Dacă adresa aparține unui cont de angajat, vei primi în câteva minute un email cu un link pentru o parolă nouă.";

/** Shape of a Supabase recovery token_hash (hex, optionally "pkce_"-prefixed): bounded, URL-safe characters only. */
export const RECOVERY_TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * The recovery token from the email link's fragment (`/auth/confirm#token_hash=…&type=recovery`), or null.
 * A fragment never leaves the browser: it is not in server or proxy logs, in the Referer, or in any cache key.
 */
export function recoveryTokenFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const token = params.get("token_hash") ?? "";
  return params.get("type") === "recovery" && RECOVERY_TOKEN.test(token) ? token : null;
}
