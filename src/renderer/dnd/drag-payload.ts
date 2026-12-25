/** The image of a panel. */
export const DRAG_MIME = "application/x-mosaic-drag";

/**
 * Files by path. A type of their own, because a `dragover` can read only the
 * types: these are copied into a panel, and an image of the figure is moved.
 */
export const FILES_MIME = "application/x-mosaic-files";

/** The panel whose image is dragged. */
export interface DragPayload {
  panelId: string;
}

export function serializeDrag(p: DragPayload): string {
  return JSON.stringify(p);
}

export function parseDrag(raw: string): DragPayload | null {
  const v = parseJson(raw);
  if (typeof v !== "object" || v === null) return null;
  const { panelId } = v as Record<string, unknown>;
  return typeof panelId === "string" ? { panelId } : null;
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

/**
 * Where dragged files come from, as far as the types say: the left panel, or
 * another app (`system`). Null for an image of the figure, which is no file.
 */
export function dragKindOf(
  types: readonly string[],
): "files" | "system" | null {
  if (types.includes(DRAG_MIME)) return null;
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
