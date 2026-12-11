import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/**
 * The app's own proof that this browser verified a recovery link (HIGH-03). Supabase's `amr` claim only says
 * how a session signed in (a recovery link is recorded as "otp", like any OTP), so after the user's POST
 * verifies the token, the server sets this cookie: an HMAC-SHA256 over {user, Supabase session, expiry},
 * keyed with RECOVERY_PROOF_SECRET. HttpOnly, so page scripts cannot read or replace it; signed, so a browser
 * cannot make or edit one; bound to the session, so it is worthless with any other sign-in.
 */
export const RECOVERY_COOKIE = "amici_recovery";
export const RECOVERY_WINDOW_SECONDS = 15 * 60;

type Binding = { sub: string; sid: string };

function key(): Buffer | null {
  const secret = process.env.RECOVERY_PROOF_SECRET;
  return secret && secret.length >= 32 ? Buffer.from(secret) : null;
}

const mac = (k: Buffer, payload: string) => createHmac("sha256", k).update(`recovery.${payload}`).digest("base64url");

export function signRecoveryProof({ sub, sid }: Binding, now = Date.now()): string | null {
  const k = key();
  if (!k) return null;
  const payload = Buffer.from(JSON.stringify({ sub, sid, exp: Math.floor(now / 1000) + RECOVERY_WINDOW_SECONDS })).toString("base64url");
  return `${payload}.${mac(k, payload)}`;
}

export function verifyRecoveryProof(value: string | undefined, { sub, sid }: Binding, now = Date.now()): boolean {
  const k = key();
  const parts = value?.split(".") ?? [];
  if (!k || parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const [payload, given] = parts;
  const expected = Buffer.from(mac(k, payload));
  if (Buffer.byteLength(given) !== expected.length || !timingSafeEqual(Buffer.from(given), expected)) return false;
  let data: { sub?: unknown; sid?: unknown; exp?: unknown };
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return false;
  }
  const t = Math.floor(now / 1000);
  return data.sub === sub && data.sid === sid && typeof data.exp === "number" && data.exp > t && data.exp <= t + RECOVERY_WINDOW_SECONDS;
}

/** Sets the proof for this user and session; false (nothing set) without a usable secret. Server Functions only. */
export async function setRecoveryCookie(binding: Binding): Promise<boolean> {
  const value = signRecoveryProof(binding);
  if (!value) return false;
  (await cookies()).set(RECOVERY_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: RECOVERY_WINDOW_SECONDS,
  });
  return true;
}

export async function hasRecoveryProof(binding: Binding): Promise<boolean> {
  return verifyRecoveryProof((await cookies()).get(RECOVERY_COOKIE)?.value, binding);
}

/** Server Functions only (cookies cannot be changed while a page renders). */
export async function clearRecoveryCookie(): Promise<void> {
  (await cookies()).delete(RECOVERY_COOKIE);
}
