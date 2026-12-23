import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages serves the app from /<repo>/; override with VITE_BASE.
  base: process.env.VITE_BASE ?? "./",
  // The SDK loads its WASM session component with new URL(..., import.meta.url);
  // pre-bundling would break that path.
  optimizeDeps: { exclude: ["@terminal3/t3n-sdk"] },
  build: { target: "esnext" },
  esbuild: { target: "esnext" },
});
