import { z } from "zod";

// The app's Content-Security-Policy is script-src 'self' (no eval). zod 4 otherwise probes `new Function("")` to
// decide whether it can JIT-compile object parsers, and the browser reports that probe as a CSP violation.
// Jitless parsing gives the same results without the probe.
z.config({ jitless: true });

export * from "./schemas.js";
export * from "./api.js";
