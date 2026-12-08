import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildCsp, inlineStyleHashes } from "./src/lib/csp";

// public/offline.html carries its own <style> (it must work from the service worker cache alone)
const offlineStyleHashes = inlineStyleHashes(readFileSync(join(process.cwd(), "public", "offline.html"), "utf8"));

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: buildCsp({
              dev: process.env.NODE_ENV !== "production",
              supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
              styleHashes: offlineStyleHashes,
            }),
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // the staff scanner needs the camera on this site only; nothing else is used
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
