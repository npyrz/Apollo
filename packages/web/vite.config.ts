import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const HUB = process.env["APOLLO_HUB"] ?? "http://127.0.0.1:7400";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: HUB,
        changeOrigin: true,
        // The hub refuses changes from other websites, and to it, this
        // development server is one.
        headers: { origin: HUB },
      },
    },
  },
});
