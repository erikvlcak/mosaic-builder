/** An image of the figure, or of the tray. */
export const DRAG_MIME = "application/x-mosaic-drag";

/**
 * Files by path. A type of their own, because a `dragover` can read only the
 * types: these are copied into a panel, and an image of the figure is moved.
 */
export const FILES_MIME = "application/x-mosaic-files";

export type DragPayload =
  | { kind: "image"; imageId: string }
  | { kind: "panel"; panelId: string };

export function serializeDrag(p: DragPayload): string {
  return JSON.stringify(p);
}

export function parseDrag(raw: string): DragPayload | null {
  const v = parseJson(raw);
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o.kind === "image") {
    if (typeof o.imageId !== "string") return null;
    return { kind: "image", imageId: o.imageId };
  }
  if (o.kind === "panel") {
    if (typeof o.panelId !== "string") return null;
    return { kind: "panel", panelId: o.panelId };
  }
  return null;
}

export function serializeFiles(paths: readonly string[]): string {
  return JSON.stringify(paths);
}

export function parseFiles(raw: string): string[] | null {
  const v = parseJson(raw);
  return Array.isArray(v) && v.every((path) => typeof path === "string")
    ? v
    : null;
}

/** What is dragged, as far as the types say. `system`: from another app. */
export function dragKindOf(
  types: readonly string[],
): "image" | "files" | "system" | null {
  if (types.includes(DRAG_MIME)) return "image";
  if (types.includes(FILES_MIME)) return "files";
  return types.includes("Files") ? "system" : null;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
