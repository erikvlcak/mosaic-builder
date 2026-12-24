import type { ExportLayout, ExportPicture } from "../../src/preload/api";

export function picturesOf({ panels }: ExportLayout): ExportPicture[] {
  return panels.flatMap((p) => (p.kind === "picture" ? [p] : []));
}
