import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiTarget = `http://127.0.0.1:${process.env.PORT || "4000"}`;

export default defineConfig({
  root: import.meta.dirname,
  publicDir: "../assets",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": apiTarget,
      "/auth": apiTarget,
      "/mcp": apiTarget,
      "/upload": apiTarget,
      "/media": apiTarget,
      "/healthz": apiTarget,
    },
  },
});
