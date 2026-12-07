import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// base "./" + hash routing lets the site work from any GitHub Pages path.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  build: { chunkSizeWarningLimit: 600 },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
