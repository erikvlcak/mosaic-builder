import type {
  ExportFormat,
  ExportLayout,
  ExportOverlay,
} from "../../preload/api";
import type { ExportDepth } from "../../renderer/model/export-size";

export interface ExportJob {
  format: ExportFormat;
  depth: ExportDepth;
  /** 1–100, for JPEG only. */
  quality: number;
  layout: ExportLayout;
  /** Not the name the user chose: main renames the file once it is complete. */
  outPath: string;
  /** An empty folder for this export alone. Main removes it. */
  scratchDir: string;
}

/** Sent to the export process: one `start`, any overlays, one `finish`. */
export type ExportCommand =
  | { kind: "start"; job: ExportJob }
  | { kind: "overlay"; overlay: ExportOverlay }
  | { kind: "finish" };

/** Every command gets one `done`, in order. `failed` ends the export. */
export type ExportReport =
  | { kind: "progress"; share: number }
  | { kind: "done" }
  | { kind: "failed"; message: string };
