import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./manifest.config.ts";

export default defineConfig({
  plugins: [react(), crx({ manifest })],
  build: { target: "esnext", sourcemap: true },
  server: {
    port: 5173,
    strictPort: true,
    hmr: { port: 5173 },
    // The HMR client runs inside chrome-extension:// pages.
    cors: { origin: [/^chrome-extension:\/\//] },
  },
});
