// Runs in the browser before the app (Next.js instrumentation-client). Zod probes `Function("")` on its
// first parse to decide whether to compile validators; the production CSP forbids eval, so the probe would
// log a CSP violation on every form. jitless skips the probe and keeps the plain validator.
import { config } from "zod";

config({ jitless: true });
