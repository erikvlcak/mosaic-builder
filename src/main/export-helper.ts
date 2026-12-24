import type { ExportCommand } from "./export/export-protocol";
import { createExportRun } from "./export/run-export";

// Entry of the export process (large images, design D10). It does not exit by
// itself: whoever forks it has to end it.
const run = createExportRun((r) => process.parentPort.postMessage(r));
process.parentPort.on("message", (event) => {
  void run(event.data as ExportCommand);
});
