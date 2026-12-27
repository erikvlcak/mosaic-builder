import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";

/**
 * The page gets no address to read from: the built app is loaded from a file,
 * where `'self'` would mean every file on the disk. Only the dev server needs
 * its own, for updates.
 */
const devConnections: Plugin = {
  name: "dev-connections",
  apply: "serve",
  transformIndexHtml: (html) =>
    html.replace(
      "default-src 'none'",
      "default-src 'none'; connect-src 'self'",
    ),
};

export default defineConfig({
  publicDir: "resources",
  plugins: [
    react(),
    devConnections,
    electron({
      main: {
        entry: {
          index: "src/main/index.ts",
          "disk-helper": "src/main/disk-helper.ts",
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
