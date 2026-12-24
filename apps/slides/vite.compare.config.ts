import { resolve } from "node:path";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite-plus";

/** The page that draws imported slides for `e2e/powerpoint/compare.mjs` (issue #923), on its own: no server, nobody signed in. */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  base: "/",
  publicDir: false,
  plugins: [tailwindcss(), viteReact()],
  build: {
    outDir: "dist/compare",
    emptyOutDir: true,
    rollupOptions: { input: resolve(import.meta.dirname, "compare.html") },
  },
});
