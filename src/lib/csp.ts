import { createHash } from "node:crypto";

/**
 * Content-Security-Policy for every response (next.config.ts). Stage 1 of docs/ARCHITECTURE.md:
 * no nonce yet, because a nonce forces dynamic rendering of every page; scripts therefore keep
 * 'unsafe-inline' (Next.js writes per-page inline bootstrap scripts) but may only come from this
 * site. The only other origin is the Supabase project, reached by the browser for SMS codes.
 */
export function buildCsp({
  dev,
  supabaseUrl,
  styleHashes = [],
}: {
  dev: boolean;
  supabaseUrl: string | undefined;
  /** Hashes of inline <style> blocks in static pages (public/offline.html), from inlineStyleHashes. */
  styleHashes?: string[];
}): string {
  const supabase = httpsOrigin(supabaseUrl);
  return [
    "default-src 'self'",
    // shortcut: 'unsafe-inline' scripts until the nonce stage (needs all pages dynamic; planned for 8C).
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    // Style sheets only from this site plus the hashed static <style> blocks; inline style attributes
    // (a few computed offsets) are allowed. Development keeps 'unsafe-inline' alone: next to a hash,
    // browsers ignore 'unsafe-inline'.
    `style-src 'self'${dev ? " 'unsafe-inline'" : styleHashes.map((h) => ` ${h}`).join("")}`,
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
