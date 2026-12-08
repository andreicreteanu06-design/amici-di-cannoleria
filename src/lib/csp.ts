import { createHash } from "node:crypto";

/**
 * Content-Security-Policy. Two uses (docs/ARCHITECTURE.md, security mechanisms):
 * - pages (src/proxy.ts, stage 2): a fresh nonce per request; scripts run only with that nonce, and
 *   'strict-dynamic' lets them load the rest of Next.js. No 'unsafe-inline' scripts. Every page is
 *   rendered per request (cacheComponents is off) so Next.js can put the nonce on its scripts.
 * - static files (next.config.ts): no nonce exists, so no inline script at all.
 * The only other origin is the Supabase project, reached by the browser for SMS codes.
 */
export function buildCsp({
  dev,
  supabaseUrl,
  styleHashes = [],
  nonce,
}: {
  dev: boolean;
  supabaseUrl: string | undefined;
  /** Hashes of inline <style> blocks in static pages (public/offline.html), from inlineStyleHashes. */
  styleHashes?: string[];
  /** Per-request nonce from createNonce(); pages only. */
  nonce?: string;
}): string {
  if (nonce !== undefined && !/^[A-Za-z0-9+/]+={0,2}$/.test(nonce)) throw new Error("invalid CSP nonce");
  const supabase = httpsOrigin(supabaseUrl);
  const n = nonce ? ` 'nonce-${nonce}'` : "";
  return [
    "default-src 'self'",
    // React needs eval in development only (error stacks); never in production.
    `script-src 'self'${nonce ? `${n} 'strict-dynamic'` : ""}${dev ? " 'unsafe-eval'" : ""}`,
    // Style sheets from this site, Next.js inline styles by nonce, static <style> blocks by hash; inline style
    // attributes (a few computed offsets) are allowed. Development keeps 'unsafe-inline' alone: next to a
    // hash or a nonce, browsers ignore 'unsafe-inline'.
    `style-src 'self'${dev ? " 'unsafe-inline'" : `${n}${styleHashes.map((h) => ` ${h}`).join("")}`}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${supabase ? ` ${supabase}` : ""}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** 128 random bits, base64: unpredictable and new for every page request. */
export function createNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** CSP hashes ('sha256-…') of every <style> block in a static HTML page. */
export function inlineStyleHashes(html: string): string[] {
  return [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(
    (m) => `'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`,
  );
}

/** The origin of an https URL, or undefined for anything else (so a bad value cannot widen the policy). */
function httpsOrigin(value: string | undefined): string | undefined {
  if (!value || /[\s;,]/.test(value.trim())) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}
