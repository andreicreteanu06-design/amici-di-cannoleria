/**
 * The card QR holds only a random 64-hex token (migration 100). Accepts scanned, typed or pasted
 * text: spaces, dashes and letter case are ignored. Anything else is not a card.
 */
export function normalizeQrToken(input: string): string | null {
  const token = input.trim().toLowerCase().replace(/[\s-]/g, "");
  return /^[0-9a-f]{64}$/.test(token) ? token : null;
}

/** "1a2b3c4d…" → "1a2b 3c4d …", for reading the code aloud or typing it. */
export function groupQrToken(token: string): string {
  return token.match(/.{1,4}/g)?.join(" ") ?? token;
}
