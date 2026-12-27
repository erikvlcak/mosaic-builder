import type { DragEvent } from "react";
import type { FileDropHandlers } from "../hooks/useFileDrops";
import type { DocumentHandle } from "../tabs/useTabs";
import { dragKindOf } from "./drag-payload";

/**
 * Drops from another app on the top bar and the tabs, for the visible document.
 * The rest of the window is the documents' own (`useFileDrops`).
 */
export function shellDrops(
  activeHandle: () => DocumentHandle | undefined,
): Pick<FileDropHandlers, "onDragOver" | "onDrop"> {
  const isFromSystem = (e: DragEvent): boolean =>
    dragKindOf(e.dataTransfer.types) === "system";
  return {
    onDragOver: (e) => {
      if (!isFromSystem(e)) return;
      e.preventDefault();
      const isWelcome = activeHandle()?.takesFiles() === true;
      e.dataTransfer.dropEffect = isWelcome ? "copy" : "none";
    },
    onDrop: (e) => {
      if (!isFromSystem(e)) return;
      e.preventDefault();
      // The list is empty again right after the event.
      const files = Array.from(e.dataTransfer.files);
      const document = activeHandle();
      if (document?.takesFiles() === true) document.dropFiles(files);
    },
  };
}
