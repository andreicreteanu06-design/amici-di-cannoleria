/** Unit tests for the Content-Security-Policy builder used by next.config.ts. */
import { describe, expect, it } from "vitest";
import { buildCsp, createNonce, inlineStyleHashes } from "@/lib/csp";

const directive = (csp: string, name: string) => csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `) || d === name);

describe("Content-Security-Policy", () => {
  it("allows only this site by default and blocks plugins, framing, foreign forms and base changes", () => {
    const csp = buildCsp({ dev: false, supabaseUrl: undefined });
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "worker-src")).toBe("worker-src 'self'");
    expect(directive(csp, "img-src")).toBe("img-src 'self' data:");
  });

  it("allows eval only in development", () => {
    expect(directive(buildCsp({ dev: false, supabaseUrl: undefined }), "script-src")).not.toContain("'unsafe-eval'");
    expect(directive(buildCsp({ dev: true, supabaseUrl: undefined }), "script-src")).toContain("'unsafe-eval'");
  });

  it("lets the browser reach the Supabase project origin and nothing else", () => {
    const csp = buildCsp({ dev: false, supabaseUrl: "https://abcdefgh.supabase.co/" });
    expect(directive(csp, "connect-src")).toBe("connect-src 'self' https://abcdefgh.supabase.co");
    expect(directive(buildCsp({ dev: false, supabaseUrl: undefined }), "connect-src")).toBe("connect-src 'self'");
  });

  it("hashes each inline <style> block of a static page", () => {
    // sha256 of "a{}" in base64, as browsers compute it for style-src
    expect(inlineStyleHashes("<head><style>a{}</style></head>")).toEqual(["'sha256-X1RutGBrXCt9KkSaXMK7tHftWiRscFHOhxsS8tv8hBk='"]);
    expect(inlineStyleHashes("<p>no style</p>")).toEqual([]);
  });

  it("allows hashed inline styles in production only (a hash would switch off 'unsafe-inline' in development)", () => {
    const hash = "'sha256-abc='";
    expect(directive(buildCsp({ dev: false, supabaseUrl: undefined, styleHashes: [hash] }), "style-src")).toBe(`style-src 'self' ${hash}`);
    expect(directive(buildCsp({ dev: true, supabaseUrl: undefined, styleHashes: [hash] }), "style-src")).toBe("style-src 'self' 'unsafe-inline'");
  });

  it("ignores a Supabase URL that is not a plain https origin", () => {
    for (const bad of ["http://abcdefgh.supabase.co", "not a url", "https://x.supabase.co; script-src *", "javascript:alert(1)"]) {
      expect(directive(buildCsp({ dev: false, supabaseUrl: bad }), "connect-src"), bad).toBe("connect-src 'self'");
    }
  });

  it("gives pages a nonce policy with strict-dynamic and no 'unsafe-inline' scripts (stage 2)", () => {
    const prod = directive(buildCsp({ dev: false, supabaseUrl: undefined, nonce: "QUJDRA==" }), "script-src");
    expect(prod).toBe("script-src 'self' 'nonce-QUJDRA==' 'strict-dynamic'");
    const dev = directive(buildCsp({ dev: true, supabaseUrl: undefined, nonce: "QUJDRA==" }), "script-src");
    expect(dev).toBe("script-src 'self' 'nonce-QUJDRA==' 'strict-dynamic' 'unsafe-eval'");
  });

  it("allows no inline script at all in the policy for static files", () => {
    expect(directive(buildCsp({ dev: false, supabaseUrl: undefined }), "script-src")).toBe("script-src 'self'");
  });

  it("refuses a nonce that is not plain base64 (no way to inject directives)", () => {
    for (const bad of ["", "abc'; script-src *", "a b", "x;y"]) {
      expect(() => buildCsp({ dev: false, supabaseUrl: undefined, nonce: bad }), bad).toThrow();
    }
  });

  it("creates a fresh base64 nonce of 128 random bits for every request", () => {
    const a = createNonce();
    const b = createNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(a).not.toBe(b);
  });
});
