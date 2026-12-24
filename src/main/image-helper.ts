import { handleHelperRequest } from "./images/helper-handler";
import type { HelperRequest } from "./images/helper-protocol";

// Entry of the helper process that main forks (large images design D1). sharp
// runs only here and in the export process (export-helper.ts), so that a crash
// in native decoding can't take the app and its unsaved tabs with it.
process.parentPort.on("message", (event) => {
  void handleHelperRequest(event.data as HelperRequest).then((response) => {
    process.parentPort.postMessage(response);
  });
});
