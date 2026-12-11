/**
 * The app's own proof that a session came from a recovery link (src/lib/recovery-proof.ts): an HMAC-signed
 * value bound to the user and the Supabase session, valid at most 15 minutes. No mocks: pure crypto.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RECOVERY_WINDOW_SECONDS, signRecoveryProof, verifyRecoveryProof } from "@/lib/recovery-proof";

const SECRET = "test-only-recovery-secret-0123456789abcdef";
const who = { sub: "user-1", sid: "session-1" };
const now = Date.UTC(2027, 0, 15, 10, 0, 0);

beforeEach(() => {
  process.env.RECOVERY_PROOF_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.RECOVERY_PROOF_SECRET;
});

describe("the signed recovery proof", () => {
  it("is accepted for the same user and session until it expires, and never after", () => {
    const proof = signRecoveryProof(who, now)!;
    expect(verifyRecoveryProof(proof, who, now)).toBe(true);
    expect(verifyRecoveryProof(proof, who, now + (RECOVERY_WINDOW_SECONDS - 1) * 1000)).toBe(true);
    expect(verifyRecoveryProof(proof, who, now + RECOVERY_WINDOW_SECONDS * 1000)).toBe(false);
    expect(RECOVERY_WINDOW_SECONDS).toBe(15 * 60);
  });

  it("is refused for another user or another session of the same user", () => {
    const proof = signRecoveryProof(who, now)!;
    expect(verifyRecoveryProof(proof, { ...who, sub: "user-2" }, now)).toBe(false);
    expect(verifyRecoveryProof(proof, { ...who, sid: "session-2" }, now)).toBe(false);
  });

  it("is refused when any part was changed, or when it is not a proof at all", () => {
    const proof = signRecoveryProof(who, now)!;
    const [payload, mac] = proof.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "user-2", sid: "session-1", exp: now / 1000 + 600 })).toString("base64url");
    const flip = (s: string) => (s[0] === "A" ? "B" : "A") + s.slice(1);
    for (const bad of [`${forged}.${mac}`, `${payload}.${flip(mac)}`, `${flip(payload)}.${mac}`, `${payload}.`, payload, `${proof}.x`, "", "a.b", undefined]) {
      expect(verifyRecoveryProof(bad, who, now), String(bad)).toBe(false);
    }
  });

  it("is refused when signed with another secret, or when it claims to last longer than 15 minutes", () => {
    const proof = signRecoveryProof(who, now)!;
    process.env.RECOVERY_PROOF_SECRET = "another-recovery-secret-0123456789abcdef";
    expect(verifyRecoveryProof(proof, who, now)).toBe(false);
    // Signed "in the future": a valid MAC, but its expiry lies beyond the window from now.
    process.env.RECOVERY_PROOF_SECRET = SECRET;
    expect(verifyRecoveryProof(signRecoveryProof(who, now + 60_000)!, who, now)).toBe(false);
  });

  it("is never issued or accepted without a server secret of at least 32 characters", () => {
    const proof = signRecoveryProof(who, now)!;
    for (const secret of [undefined, "", "too-short-secret"]) {
      if (secret === undefined) delete process.env.RECOVERY_PROOF_SECRET;
      else process.env.RECOVERY_PROOF_SECRET = secret;
      expect(signRecoveryProof(who, now)).toBeNull();
      expect(verifyRecoveryProof(proof, who, now)).toBe(false);
    }
  });
});
