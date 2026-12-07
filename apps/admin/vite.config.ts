import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
// A relative import, so Vite bundles the TypeScript source into the config.
import { THEME_SCRIPT } from "../../packages/contracts/src/theme.ts";

const repoFile = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

/** The brand's favicons, published from the repository's one copy (assets/brand). */
const repoFiles: Record<string, string> = {
  "favicon.svg": repoFile("assets/brand/favicon-32.svg"),
  "favicon.ico": repoFile("assets/brand/favicon.ico"),
};

function repoAssets(): Plugin {
  return {
    name: "portifact-admin-repo-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const source = repoFiles[(req.url ?? "").replace(/^\//, "")];
        if (!source) return next();
        res.end(readFileSync(source));
      });
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(repoFiles)) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(source) });
      }
    },
  };
}

/**
 * The dashboard's theme script at the end of the page's `<head>`, so the stored theme (shared
 * with portifact.com through the preference cookie) applies before the body is painted. Its exact
 * text is the panel's only inline script, allowed by `THEME_SCRIPT_HASH` in `ADMIN_CSP`.
 */
function themeScript(): Plugin {
  return {
    name: "portifact-admin-theme-script",
    transformIndexHtml: () => [{ tag: "script", children: THEME_SCRIPT, injectTo: "head" }],
  };
}

// The admin panel's single-page app (decision 0030), served by the portifact-admin Worker from
// dist/ after its Access check.
export default defineConfig({
  plugins: [react(), tailwindcss(), repoAssets(), themeScript()],
  server: { fs: { allow: ["../.."] } },
  build: { outDir: "dist", emptyOutDir: true },
});
