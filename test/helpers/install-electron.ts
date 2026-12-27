import { createRequire } from "node:module";

/**
 * Electron's package downloads the program when it is first asked for it. Done
 * once before the test files, which run at the same time.
 */
export default function installElectron(): void {
  createRequire(__filename)("electron");
}
