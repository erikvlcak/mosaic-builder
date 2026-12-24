import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";

export default defineConfig({
  publicDir: "resources",
  plugins: [
    react(),
    electron({
      main: {
        entry: {
          index: "src/main/index.ts",
          "image-helper": "src/main/image-helper.ts",
          "export-helper": "src/main/export-helper.ts",
        },
        vite: {
          build: {
            outDir: "dist-electron/main",
            rollupOptions: {
              external: ["electron", "sharp"],
            },
          },
        },
      },
      preload: {
        input: "src/preload/preload.ts",
        vite: {
          build: {
            outDir: "dist-electron/preload",
            rollupOptions: {
              external: ["electron"],
            },
          },
        },
      },
      renderer: {},
    }),
  ],
  build: {
    outDir: "dist/renderer",
  },
});
