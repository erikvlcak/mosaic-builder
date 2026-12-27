import { answerDisk } from "./disk/disk-handler";
import type { DiskRequest } from "./disk/disk-protocol";

// Entry of the process that main reads and writes the user's files through, see
// `disk/disk-host.ts`.
process.parentPort.on("message", (event) => {
  void answerDisk(event.data as DiskRequest).then((answer) => {
    process.parentPort.postMessage(answer);
  });
});
