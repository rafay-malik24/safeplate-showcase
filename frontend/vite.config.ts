import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { appTokensCss } from "./src/design/appTokens.ts";

const HERE = fileURLToPath(new URL(".", import.meta.url));

/**
 * Writes src/styles/tokens.generated.css (the app's A1 Stainless light + dark tokens as --ui-* and --sp-*)
 * from src/design/palettes.ts whenever dev or build starts, so the CSS never drifts from the palette the
 * contrast gate checks. Static CSS: no runtime token writes, no flash, CSP-safe. Only writes on change.
 */
function appTokens(): Plugin {
  return {
    name: "safeplate-app-tokens",
    buildStart() {
      const file = resolve(HERE, "src/styles/tokens.generated.css");
      const css = appTokensCss();
      if (!existsSync(file) || readFileSync(file, "utf8") !== css) writeFileSync(file, css);
    },
  };
}

export default defineConfig({
  plugins: [appTokens(), react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // Phase 4: Fastify on :3000 serves /api/v1; same-origin in production.
    proxy: { "/api": "http://127.0.0.1:8787" }, // the Worker (wrangler dev)
    headers: {
      // Keeps a Referer on OSM tile requests (tile usage policy) without leaking paths.
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff",
    },
  },
  build: { target: "es2022" },
});
