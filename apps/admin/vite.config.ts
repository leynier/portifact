import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The admin panel's single-page app (decision 0030), served by the portifact-admin Worker from
// dist/ after its Access check. No theme script: the panel follows the system theme, so its page
// policy allows no inline script at all.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { fs: { allow: ["../.."] } },
  build: { outDir: "dist", emptyOutDir: true },
});
