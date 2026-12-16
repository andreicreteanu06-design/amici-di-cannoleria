/**
 * E2E (real Chromium, local production build, no Supabase): public pages, the Content-Security-Policy,
 * client-side validation, the installable-app files and phone-width layout. Signed-in pages are not
 * tested here: there is no Supabase project and no session is faked.
 */
import { expect, type Page, test } from "@playwright/test";

/** Collects CSP violations (DOM events and console reports) for the page's lifetime. */
async function watchCsp(page: Page) {
  const reports: string[] = [];
  page.on("console", (m) => {
    if (/Content[- ]Security[- ]Policy/i.test(m.text())) reports.push(m.text());
  });
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  return async () => [...reports, ...(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp))];
}

const PUBLIC_PAGES = ["/", "/inscriere", "/card/intrare", "/login", "/login/resetare", "/auth/confirm", "/termeni", "/confidentialitate"];

test("every public page sends the production CSP and loads without a CSP violation", async ({ page }) => {
  const violations = await watchCsp(page);
  for (const path of PUBLIC_PAGES) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    const csp = response?.headers()["content-security-policy"] ?? "";
    expect(csp, path).toContain("default-src 'self'");
    expect(csp, path).toContain("frame-ancestors 'none'");
    expect(csp, path).toContain("object-src 'none'");
    expect(csp, path).not.toContain("unsafe-eval");
    await page.waitForLoadState("networkidle");
  }
  expect(await violations()).toEqual([]);
});

test("every page gets its own nonce: header and every script tag agree, and it changes per request", async ({ request }) => {
  const nonces: string[] = [];
  for (const path of ["/", "/inscriere", "/login", "/", "/termeni"]) {
    const response = await request.get(path);
    const csp = response.headers()["content-security-policy"] ?? "";
    const scriptSrc = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src ")) ?? "";
    const nonce = scriptSrc.match(/'nonce-([A-Za-z0-9+/=]+)'/)?.[1];
    expect(nonce, path).toBeTruthy();
    expect(scriptSrc, path).toContain("'strict-dynamic'");
    expect(scriptSrc, path).not.toContain("'unsafe-inline'");
    const html = await response.text();
    const scripts = html.match(/<script\b[^>]*>/g) ?? [];
    expect(scripts.length, path).toBeGreaterThan(0);
    for (const tag of scripts) expect(tag, path).toContain(`nonce="${nonce}"`);
    nonces.push(nonce!);
  }
  expect(new Set(nonces).size).toBe(nonces.length);
});

test("static files keep the static policy: no nonce, no inline scripts, the offline page's style by hash", async ({ request }) => {
  const offline = (await request.get("/offline.html")).headers()["content-security-policy"] ?? "";
  expect(offline).toMatch(/style-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
  expect(offline).toContain("script-src 'self';");
  expect(offline).not.toContain("nonce-");
  const sw = (await request.get("/sw.js")).headers()["content-security-policy"];
  expect(sw).toBe("default-src 'self'; script-src 'self'");
});

test("the landing page offers sign-up and sign-in, and no link to staff or owner pages", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Cannoleria Titulescu");
  const links = await page.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  expect(links).toContain("/inscriere");
  expect(links).toContain("/card/intrare");
  expect(links.some((h) => h?.startsWith("/staff") || h?.startsWith("/admin"))).toBe(false);
  await page.getByRole("link", { name: "Înscrie-te" }).click();
  await expect(page).toHaveURL(/\/inscriere$/);
});

test("sign-up validates in the browser first, then reports that the code could not be sent (no Supabase here)", async ({ page }) => {
  const violations = await watchCsp(page);
  await page.goto("/inscriere");
  await page.getByRole("button", { name: "Primește codul prin SMS" }).click();
  await expect(page.getByText("Scrie-ți numele.")).toBeVisible();
  await expect(page.getByText("Introdu un număr de mobil valid, de exemplu 0722 123 456.")).toBeVisible();
  await expect(page.getByText("Pentru a te înscrie trebuie să accepți termenii programului și nota de informare.")).toBeVisible();

  await page.getByLabel("Nume").fill("Test Local");
  await page.getByLabel("Număr de mobil").fill("0700 000 001");
  await page.locator('input[name="terms"]').check();
  await page.getByRole("button", { name: "Primește codul prin SMS" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nu am putut trimite codul acum" })).toBeVisible();
  expect(await violations()).toEqual([]);
});

test("customer sign-in rejects a malformed number before anything is sent", async ({ page }) => {
  await page.goto("/card/intrare");
  await page.getByLabel("Număr de mobil").fill("123");
  await page.getByRole("button", { name: "Primește codul prin SMS" }).click();
  await expect(page.getByText("Introdu un număr de mobil valid, de exemplu 0722 123 456.")).toBeVisible();
});

test("the suspended-card page is no longer public: without a session it shows no consent choice and no withdrawal button", async ({ page }) => {
  // With Supabase configured the proxy sends this visitor to /card/intrare (unit-tested); here there is
  // no Supabase, so the page must fail closed instead of rendering a static message.
  await page.goto("/card/suspendat");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Nu mai vreau oferte și noutăți" })).toHaveCount(0);
  await expect(page.getByText(/oferte și noutăți/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Cardul tău este suspendat" })).toHaveCount(0);
});

test("staff sign-in shows the expired-link message and leads to the password reset form", async ({ page }) => {
  await page.goto("/login?eroare=link");
  await expect(page.getByRole("alert").filter({ hasText: "Linkul pentru parolă nouă nu mai este valabil" })).toBeVisible();
  await page.getByRole("link", { name: "Ai uitat parola?" }).click();
  await expect(page).toHaveURL(/\/login\/resetare$/);
  await expect(page.getByLabel("Emailul contului")).toBeVisible();
  await expect(page.getByRole("button", { name: "Trimite linkul" })).toBeVisible();
});

test("the recovery link opens on a Continue button and verifies nothing until it is pressed", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => sent.push(`${r.method()} ${r.url()}`));
  const response = await page.goto(`/auth/confirm#token_hash=${"a".repeat(56)}&type=recovery`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("button", { name: "Continuă" })).toBeVisible();
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  await page.waitForLoadState("networkidle");
  // A scanner that opens the link sends only this GET, without the token (it lives in the fragment).
  expect(sent.filter((s) => s.includes("token_hash") || s.includes("/auth/v1/verify") || s.startsWith("POST"))).toEqual([]);
  // The page reads the token once and removes it from the address bar and the history at once (L-1).
  await expect(page).toHaveURL(/\/auth\/confirm$/);
});

test("Continue sends the token read from the fragment in the POST body only", async ({ page }) => {
  const token = "b".repeat(56);
  await page.goto(`/auth/confirm#token_hash=${token}&type=recovery`);
  await expect(page).toHaveURL(/\/auth\/confirm$/);
  // The POST is stopped in the browser: this test has no Supabase to verify the token against.
  const posts: { url: string; body: string | null }[] = [];
  await page.route("**/auth/confirm", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    posts.push({ url: route.request().url(), body: route.request().postData() });
    return route.abort();
  });
  await page.getByRole("button", { name: "Continuă" }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].url).not.toContain(token);
  expect(posts[0].body).toContain(token);
});

test("pressing Continue without a valid token leads to the expired-link message", async ({ page }) => {
  await page.goto("/auth/confirm");
  await page.getByRole("button", { name: "Continuă" }).click();
  await expect(page).toHaveURL(/\/login\?eroare=link$/);
  await expect(page.getByRole("alert").filter({ hasText: "Linkul pentru parolă nouă nu mai este valabil" })).toBeVisible();
});

test("after a password change the sign-in page says to use the new password", async ({ page }) => {
  await page.goto("/login?parola=schimbata");
  await expect(page.getByRole("status").filter({ hasText: "Parola a fost schimbată. Intră cu parola nouă." })).toBeVisible();
});

test("legal pages show their title and text version, still marked as placeholders", async ({ page }) => {
  for (const [path, title] of [
    ["/termeni", "Termenii programului"],
    ["/confidentialitate", "Nota de informare"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(title);
    await expect(page.getByText(/Versiunea /)).toBeVisible();
    await expect(page.getByText(/DE COMPLETAT/)).toBeVisible();
  }
});

test("installable app: manifest, favicon, offline page, and a service worker that caches only the offline page", async ({ page, request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ start_url: "/card", display: "standalone" });
  const icon = await request.get("/icon.png");
  expect(icon.headers()["content-type"]).toBe("image/png");
  expect(await (await request.get("/offline.html")).text()).toContain("Nu ai conexiune la internet");

  await page.goto("/");
  const cached = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    return Promise.all(keys.map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)));
  });
  expect(cached.flat()).toEqual(["/offline.html"]);
});

test("the offline page renders with its own inline style under the production CSP", async ({ page }) => {
  const violations = await watchCsp(page);
  const response = await page.goto("/offline.html");
  expect(response?.headers()["content-security-policy"]).toContain("default-src 'self'");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nu ai conexiune la internet");
  // the page's <style> centres the content with a grid; blocked styles leave display: block
  expect(await page.evaluate(() => getComputedStyle(document.body).display)).toBe("grid");
  // "Încearcă din nou" reloads without script: a link to the current address, no inline handler
  const retry = page.getByRole("link", { name: "Încearcă din nou" });
  await expect(retry).toHaveAttribute("href", "");
  await retry.click();
  await expect(page).toHaveURL(/\/offline\.html$/);
  expect(await violations()).toEqual([]);
});

test("public pages fit a 320px phone without horizontal scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/", "/inscriere", "/card/intrare", "/login", "/login/resetare"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBe(0);
  }
});
