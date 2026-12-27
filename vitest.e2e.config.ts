import { defineConfig } from "vitest/config";

/** Tests of the built app in a real window. `pnpm test:e2e` builds it first. */
export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["./test/helpers/install-electron.ts"],
    include: ["test/e2e/**/*.e2e.ts"],
    testTimeout: 120_000,
    hookTimeout: 60_000,
  },
});
