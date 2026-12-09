import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Precaches the built shell (JS, CSS, HTML, icon). The drill library is bundled JS, so it's
      // in the precache too. /api is never cached: answers come from the server or the queue.
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,webmanifest}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
      },
      manifest: {
        name: "Offline Snow Coach",
        short_name: "Snow Coach",
        description: "Snowboard coaching that works with patchy mountain signal.",
        theme_color: "#0b3d5c",
        background_color: "#0b3d5c",
        display: "standalone",
        icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
      },
    }),
  ],
  server: { proxy: { "/api": "http://localhost:3001" } },
  test: { environment: "node" },
});
