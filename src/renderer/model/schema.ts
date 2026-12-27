/**
 * `.mosaic` file schema + a hand-rolled validator returning a typed Result.
 * Only the current version opens. A file from another one gets a sentence of its
 * own (`savedByAnother`), and nothing is converted.
 *
 * We don't use zod — the codebase has no validator dep, the schema is small,
 * and the error messages are tightly tied to the file shape.
 *
 * The on-disk file mirrors `FigureState` (under a `state` field) plus a
 * `canvas` block for figure dimensions/background and book-keeping fields
 * (schemaVersion, app, appVersion, timestamps). Pool entries on disk gain
 * an optional `relPath` (relative to the .mosaic file), added by
 * `serialize.ts`, not the reducer. A `sha256` is accepted and ignored: to
 * compare it the app would have to read whole originals (large images,
 * design D9). The open folders are a field at the root, because Undo never
 * changes them and all of `state` becomes `FigureState` (file tree, design D12).
 */

import type { FigureState } from "./figure-state";
import type { ImagePoolItem } from "./pool";
import { assertPanelsValid, type Panel } from "./panels";
import type { GridLayout } from "./grid-layout";
import { messageOf } from "./message-of";

export const CURRENT_SCHEMA_VERSION = 5;

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

type PoolEntry = ImagePoolItem & { relPath?: string; sha256?: string };

export interface MosaicFile {
  schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  app: "mosaic-builder";
  appVersion: string;
  createdAt: string;
  modifiedAt: string;
  canvas: {
    widthPx: number;
    heightPx: number;
    background: string;
  };
  /**
   * Mirrors `FigureState` 1:1, except that pool entries may carry `relPath`
   * and `sha256`, which the runtime store ignores.
   */
  state: Omit<FigureState, "pool"> & { pool: PoolEntry[] };
  /** In the order they are listed. Absent when none is open. */
  folders?: MosaicFolder[];
}

/** An open folder of the file tree. */
export interface MosaicFolder {
  /** Absolute, as the system spells it. */
  path: string;
  /** From the .mosaic file's folder, with `/`. Main adds it on save. */
  relPath?: string;
  /**
   * What is expanded in it: paths from the folder, with `/` on every system,
   * and `"."` for the folder itself. So they hold wherever the folder is found.
   */
  expanded: string[];
}

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function isStr(x: unknown): x is string {
  return typeof x === "string";
}

function isNum(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x);
}

function isInt(x: unknown): x is number {
  return isNum(x) && Number.isInteger(x);
}

function isHex(x: unknown): x is string {
  return isStr(x) && /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(x);
}

function err<T>(msg: string): Result<T> {
  return { ok: false, error: msg };
}

function validatePool(x: unknown, path: string): Result<PoolEntry[]> {
  if (!Array.isArray(x)) return err(`${path}: expected array`);
  const arr = x as unknown[];
  const out: PoolEntry[] = [];
  for (let i = 0; i < arr.length; i++) {
    const item: unknown = arr[i];
    if (!isObj(item)) return err(`${path}[${i}]: expected object`);
    if (!isStr(item.id)) return err(`${path}[${i}].id: expected string`);
    if (!isStr(item.filename))
      return err(`${path}[${i}].filename: expected string`);
    if (!isStr(item.filePath))
      return err(`${path}[${i}].filePath: expected string`);
    if (
      item.mime !== "image/png" &&
      item.mime !== "image/jpeg" &&
      item.mime !== "image/tiff"
    ) {
      return err(`${path}[${i}].mime: must be image/png|image/jpeg|image/tiff`);
    }
    if (!isInt(item.width) || item.width <= 0)
      return err(`${path}[${i}].width: positive int`);
    if (!isInt(item.height) || item.height <= 0)
      return err(`${path}[${i}].height: positive int`);
    if (item.bitDepth !== 8 && item.bitDepth !== 16) {
      return err(`${path}[${i}].bitDepth: must be 8 or 16`);
    }
    if (item.relPath !== undefined && !isStr(item.relPath)) {
      return err(`${path}[${i}].relPath: expected string`);
    }
    if (item.sha256 !== undefined && !isStr(item.sha256)) {
      return err(`${path}[${i}].sha256: expected string`);
    }
    if (item.calibration !== undefined) {
      const c = item.calibration;
      if (!isObj(c)) return err(`${path}[${i}].calibration: expected object`);
      if (c.unit !== "um" && c.unit !== "mm" && c.unit !== "px") {
        return err(`${path}[${i}].calibration.unit: must be um|mm|px`);
      }
      if (!isNum(c.pixelsPerUnit) || c.pixelsPerUnit <= 0) {
        return err(`${path}[${i}].calibration.pixelsPerUnit: positive number`);
      }
      if (c.source !== "tiff-meta" && c.source !== "manual") {
        return err(
          `${path}[${i}].calibration.source: must be tiff-meta|manual`,
        );
      }
      if (c.needsCheck !== undefined && c.needsCheck !== true) {
        return err(`${path}[${i}].calibration.needsCheck: must be true`);
      }
    }
    out.push(item as unknown as PoolEntry);
  }
  return { ok: true, value: out };
}

function validatePanels(
  x: unknown,
  path: string,
  rows: number,
  cols: number,
): Result<Panel[]> {
  if (!Array.isArray(x)) return err(`${path}: expected array`);
  const arr = x as unknown[];
  for (let i = 0; i < arr.length; i++) {
    const p: unknown = arr[i];
    if (!isObj(p)) return err(`${path}[${i}]: expected object`);
    if (!isStr(p.id)) return err(`${path}[${i}].id`);
    if (!isInt(p.row) || p.row < 0) return err(`${path}[${i}].row`);
    if (!isInt(p.col) || p.col < 0) return err(`${path}[${i}].col`);
    if (!isInt(p.rowSpan) || p.rowSpan < 1) return err(`${path}[${i}].rowSpan`);
    if (!isInt(p.colSpan) || p.colSpan < 1) return err(`${path}[${i}].colSpan`);
    if (p.imageId !== undefined && !isStr(p.imageId))
      return err(`${path}[${i}].imageId`);
    if (p.hidden !== undefined && typeof p.hidden !== "boolean") {
      return err(`${path}[${i}].hidden`);
    }
    if (p.transform !== undefined) {
      const t = p.transform;
      if (!isObj(t)) return err(`${path}[${i}].transform: expected object`);
      if (t.fit !== "contain" && t.fit !== "cover" && t.fit !== "stretch") {
        return err(`${path}[${i}].transform.fit`);
      }
      if (!isNum(t.panX)) return err(`${path}[${i}].transform.panX`);
      if (!isNum(t.panY)) return err(`${path}[${i}].transform.panY`);
      if (!isNum(t.zoom) || t.zoom <= 0)
        return err(`${path}[${i}].transform.zoom`);
      if (
        t.rotation !== 0 &&
        t.rotation !== 90 &&
        t.rotation !== 180 &&
        t.rotation !== 270
      ) {
        return err(`${path}[${i}].transform.rotation`);
      }
      if (typeof t.flipH !== "boolean")
        return err(`${path}[${i}].transform.flipH`);
      if (typeof t.flipV !== "boolean")
        return err(`${path}[${i}].transform.flipV`);
      // crop is optional (added in spec 09); pre-spec-09 files omit the field.
      // We accept any in-range rect on disk and reject out-of-range so corrupt
      // values can't slip into the renderer (the reducer also validates, but
      // the load path skips it — RESET_TO_STATE writes the state directly).
      if (t.crop !== undefined) {
        const c = t.crop;
        if (!isObj(c))
          return err(`${path}[${i}].transform.crop: expected object`);
        if (
          !isNum(c.x) ||
          !isNum(c.y) ||
          !isNum(c.w) ||
          !isNum(c.h) ||
          c.x < 0 ||
          c.y < 0 ||
          c.w <= 0 ||
          c.h <= 0 ||
          c.x + c.w > 1 ||
          c.y + c.h > 1
        ) {
          return err(`${path}[${i}].transform.crop: out of range`);
        }
      }
    }
  }
  const panels = x as Panel[];
  const ids = panels.map((p) => p.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice !== undefined) return err(`${path}: two panels are ${twice}`);
  try {
    // Before anything draws them: a huge span would take forever.
    assertPanelsValid(panels, rows, cols);
  } catch (e) {
    return err(`${path}: ${messageOf(e)}`);
  }
  return { ok: true, value: panels };
}

function validateAnnotations(
  x: unknown,
  path: string,
): Result<FigureState["annotations"]> {
  if (!Array.isArray(x)) return err(`${path}: expected array`);
  const arr = x as unknown[];
  for (let i = 0; i < arr.length; i++) {
    const a: unknown = arr[i];
    if (!isObj(a)) return err(`${path}[${i}]: expected object`);
    if (!isStr(a.id)) return err(`${path}[${i}].id`);
    if (!isNum(a.z)) return err(`${path}[${i}].z`);
    if (a.panelId !== undefined && !isStr(a.panelId))
      return err(`${path}[${i}].panelId`);
    if (a.imageId !== undefined && !isStr(a.imageId))
      return err(`${path}[${i}].imageId`);
    const k = a.kind;
    if (k === "text") {
      if (
        !isNum(a.x) ||
        !isNum(a.y) ||
        !isStr(a.text) ||
        !isStr(a.font) ||
        !isNum(a.sizePt) ||
        typeof a.bold !== "boolean" ||
        typeof a.italic !== "boolean" ||
        !isStr(a.color)
      ) {
        return err(`${path}[${i}]: malformed text annotation`);
      }
      if (a.anchor !== undefined && !isImageAnchor(a.anchor)) {
        return err(`${path}[${i}].anchor`);
      }
      // Halo is optional (UI/UX refresh); absent ⇒ off. Present-and-wrong is rejected.
      if (a.halo !== undefined && typeof a.halo !== "boolean") {
        return err(`${path}[${i}].halo`);
      }
    } else if (k === "symbol") {
      if (
        !isStr(a.symbolId) ||
        !isNum(a.x) ||
        !isNum(a.y) ||
        !isNum(a.sizePx) ||
        a.sizePx <= 0 ||
        !isNum(a.rotationDeg) ||
        !isStr(a.color) ||
        !isNum(a.strokeWidthPx) ||
        a.strokeWidthPx < 0
      ) {
        return err(`${path}[${i}]: malformed symbol annotation`);
      }
      if (a.halo !== undefined && typeof a.halo !== "boolean") {
        return err(`${path}[${i}].halo`);
      }
      if (a.anchor !== undefined && !isImageAnchor(a.anchor)) {
        return err(`${path}[${i}].anchor`);
      }
      if (a.mirrored !== undefined && typeof a.mirrored !== "boolean") {
        return err(`${path}[${i}].mirrored`);
      }
      if (a.fillMode !== "filled" && a.fillMode !== "outlined") {
        return err(`${path}[${i}].fillMode: must be 'filled' or 'outlined'`);
      }
      if (
        a.strokeStyle !== "solid" &&
        a.strokeStyle !== "dashed" &&
        a.strokeStyle !== "dotted"
      ) {
        return err(
          `${path}[${i}].strokeStyle: must be 'solid'|'dashed'|'dotted'`,
        );
      }
    } else if (k === "scalebar") {
      if (
        !isStr(a.panelId) ||
        !isNum(a.lengthValue) ||
        (a.lengthUnit !== "um" &&
          a.lengthUnit !== "mm" &&
          a.lengthUnit !== "px")
      ) {
        return err(`${path}[${i}]: malformed scalebar annotation`);
      }
    } else {
      return err(`${path}[${i}].kind: must be text|symbol|scalebar`);
    }
  }
  return { ok: true, value: x as FigureState["annotations"] };
}

function isImageAnchor(x: unknown): boolean {
  return isObj(x) && isNum(x.imgU) && isNum(x.imgV);
}

function validateGlobalStyle(
  x: unknown,
  path: string,
): Result<FigureState["globalStyle"]> {
  if (!isObj(x)) return err(`${path}: expected object`);
  const l = x.letters;
  if (!isObj(l)) return err(`${path}.letters: expected object`);
  if (typeof l.enabled !== "boolean") return err(`${path}.letters.enabled`);
  if (
    !isStr(l.font) ||
    !isNum(l.sizePt) ||
    !isHex(l.color) ||
    !isNum(l.paddingPx) ||
    typeof l.bold !== "boolean"
  ) {
    return err(`${path}.letters: malformed`);
  }
  // Italic is added in spec 08; pre-spec-08 files lack the field. Loader
  // defaults missing values to false. Reject only if it's present-and-wrong.
  if (l.italic !== undefined && typeof l.italic !== "boolean") {
    return err(`${path}.letters.italic`);
  }
  // Halo is added in the UI/UX refresh; pre-halo files lack it (absent ⇒ off).
  // Reject only if it's present-and-wrong so old files stay pixel-identical.
  if (l.halo !== undefined && typeof l.halo !== "boolean") {
    return err(`${path}.letters.halo`);
  }
  if (l.bgColor !== undefined && !isHex(l.bgColor))
    return err(`${path}.letters.bgColor`);
  if (
    l.corner !== "tl" &&
    l.corner !== "tr" &&
    l.corner !== "bl" &&
    l.corner !== "br"
  ) {
    return err(`${path}.letters.corner`);
  }
  const s = x.scalebar;
  if (!isObj(s)) return err(`${path}.scalebar: expected object`);
  if (
    !isStr(s.font) ||
    !isNum(s.sizePt) ||
    !isHex(s.color) ||
    !isHex(s.barColor) ||
    !isNum(s.thicknessPx) ||
    !isNum(s.paddingPx) ||
    typeof s.showLabel !== "boolean"
  ) {
    return err(`${path}.scalebar: malformed`);
  }
  if (s.halo !== undefined && typeof s.halo !== "boolean") {
    return err(`${path}.scalebar.halo`);
  }
  if (
    s.corner !== "tl" &&
    s.corner !== "tr" &&
    s.corner !== "bl" &&
    s.corner !== "br"
  ) {
    return err(`${path}.scalebar.corner`);
  }
  return { ok: true, value: x as unknown as FigureState["globalStyle"] };
}

/**
 * Whether an older or a newer version of the app saved the file, for which
 * there is more to say than that it can't be read.
 */
export function savedByAnother(x: unknown): "older" | "newer" | null {
  if (!isObj(x) || x.app !== "mosaic-builder" || !isInt(x.schemaVersion)) {
    return null;
  }
  if (x.schemaVersion === CURRENT_SCHEMA_VERSION) return null;
  return x.schemaVersion < CURRENT_SCHEMA_VERSION ? "older" : "newer";
}

export function validateMosaicFile(x: unknown): Result<MosaicFile> {
  if (!isObj(x)) return err("root: expected object");
  if (x.schemaVersion === undefined) return err("schemaVersion: required");
  if (x.schemaVersion !== CURRENT_SCHEMA_VERSION)
    return err(`schemaVersion: unsupported (${String(x.schemaVersion)})`);
  if (x.app !== "mosaic-builder") return err("app: must be 'mosaic-builder'");
  if (!isStr(x.appVersion)) return err("appVersion: expected string");
  if (!isStr(x.createdAt)) return err("createdAt: expected ISO string");
  if (!isStr(x.modifiedAt)) return err("modifiedAt: expected ISO string");

  if (!isObj(x.canvas)) return err("canvas: expected object");
  if (!isInt(x.canvas.widthPx) || x.canvas.widthPx <= 0)
    return err("canvas.widthPx");
  if (!isInt(x.canvas.heightPx) || x.canvas.heightPx <= 0)
    return err("canvas.heightPx");
  if (!isHex(x.canvas.background))
    return err("canvas.background: expected #RRGGBB(AA)");

  if (!isObj(x.state)) return err("state: expected object");
  const st = x.state;
  if (!isInt(st.rows) || st.rows < 1 || st.rows > 10)
    return err("state.rows: 1..10");
  if (!isInt(st.cols) || st.cols < 1 || st.cols > 10)
    return err("state.cols: 1..10");
  if (!isInt(st.gutterPx) || st.gutterPx < 0)
    return err("state.gutterPx: non-negative int");
  if (!isHex(st.gutterColor)) return err("state.gutterColor");
  // Absent in files from before the toggle: the loader takes true.
  if (st.outerGutter !== undefined && typeof st.outerGutter !== "boolean") {
    return err("state.outerGutter: expected boolean");
  }

  const pool = validatePool(st.pool, "state.pool");
  if (!pool.ok) return pool;
  const panels = validatePanels(st.panels, "state.panels", st.rows, st.cols);
  if (!panels.ok) return panels;
  const ann = validateAnnotations(st.annotations, "state.annotations");
  if (!ann.ok) return ann;
  const gs = validateGlobalStyle(st.globalStyle, "state.globalStyle");
  if (!gs.ok) return gs;

  if (!isObj(st.letterOverrides))
    return err("state.letterOverrides: expected object");
  const lo = st.letterOverrides;
  for (const k in lo) {
    const v = lo[k];
    if (!isObj(v)) {
      return err(`state.letterOverrides.${k}: expected LetterOverride object`);
    }
    const ov = v;
    if (ov.text !== undefined && !isStr(ov.text)) {
      return err(`state.letterOverrides.${k}.text`);
    }
    if (ov.style !== undefined) {
      if (!isObj(ov.style))
        return err(`state.letterOverrides.${k}.style: expected object`);
      const s = ov.style;
      if (s.color !== undefined && !isHex(s.color))
        return err(`state.letterOverrides.${k}.style.color`);
      if (s.bgColor !== undefined && !isHex(s.bgColor))
        return err(`state.letterOverrides.${k}.style.bgColor`);
      if (s.font !== undefined && !isStr(s.font))
        return err(`state.letterOverrides.${k}.style.font`);
      if (s.sizePt !== undefined && !isNum(s.sizePt))
        return err(`state.letterOverrides.${k}.style.sizePt`);
      if (s.bold !== undefined && typeof s.bold !== "boolean")
        return err(`state.letterOverrides.${k}.style.bold`);
      if (s.italic !== undefined && typeof s.italic !== "boolean")
        return err(`state.letterOverrides.${k}.style.italic`);
    }
  }
  if (
    st.letterPattern !== "uppercase" &&
    st.letterPattern !== "lowercase" &&
    st.letterPattern !== "numeric" &&
    st.letterPattern !== "uppercase-paren" &&
    st.letterPattern !== "uppercase-bracket" &&
    st.letterPattern !== "rowcol-mixed"
  ) {
    return err("state.letterPattern: invalid");
  }
  const layout = validateLayout(st.layout, "state.layout", st.rows, st.cols);
  if (!layout.ok) return layout;
  if (x.folders !== undefined) {
    const folders = validateFolders(x.folders, "folders");
    if (!folders.ok) return folders;
  }

  return { ok: true, value: x as unknown as MosaicFile };
}

function validateFolders(x: unknown, path: string): Result<MosaicFolder[]> {
  if (!Array.isArray(x)) return err(`${path}: expected array`);
  for (let i = 0; i < x.length; i++) {
    const f: unknown = x[i];
    if (!isObj(f)) return err(`${path}[${i}]: expected object`);
    if (!isStr(f.path)) return err(`${path}[${i}].path: expected string`);
    if (f.relPath !== undefined && !isStr(f.relPath))
      return err(`${path}[${i}].relPath: expected string`);
    if (!Array.isArray(f.expanded))
      return err(`${path}[${i}].expanded: expected array`);
    const bad = f.expanded.findIndex((e) => !isStr(e));
    if (bad !== -1)
      return err(`${path}[${i}].expanded[${bad}]: expected string`);
  }
  return { ok: true, value: x as MosaicFolder[] };
}

function validateLayout(
  x: unknown,
  path: string,
  rows: number,
  cols: number,
): Result<GridLayout> {
  if (!isObj(x)) return err(`${path}: expected object`);
  if (x.kind === "uniform") {
    const cw: unknown = x.colWeights;
    const rw: unknown = x.rowWeights;
    if (!Array.isArray(cw)) return err(`${path}.colWeights: expected array`);
    if (!Array.isArray(rw)) return err(`${path}.rowWeights: expected array`);
    if (cw.length !== cols)
      return err(`${path}.colWeights: length must equal cols (${cols})`);
    if (rw.length !== rows)
      return err(`${path}.rowWeights: length must equal rows (${rows})`);
    for (let i = 0; i < cw.length; i++) {
      const v: unknown = cw[i];
      if (!isNum(v) || v <= 0)
        return err(`${path}.colWeights[${i}]: positive number`);
    }
    for (let i = 0; i < rw.length; i++) {
      const v: unknown = rw[i];
      if (!isNum(v) || v <= 0)
        return err(`${path}.rowWeights[${i}]: positive number`);
    }
    return { ok: true, value: x as unknown as GridLayout };
  }
  if (x.kind === "free") {
    if (!isObj(x.rects)) return err(`${path}.rects: expected object`);
    const rects = x.rects;
    for (const k in rects) {
      const r = rects[k];
      if (!isObj(r)) return err(`${path}.rects.${k}: expected object`);
      if (!isNum(r.x) || !isNum(r.y) || !isNum(r.w) || !isNum(r.h)) {
        return err(`${path}.rects.${k}: x/y/w/h must be numbers`);
      }
      if (r.w <= 0 || r.h <= 0) {
        return err(`${path}.rects.${k}: w and h must be positive`);
      }
    }
    return { ok: true, value: x as unknown as GridLayout };
  }
  return err(`${path}.kind: must be uniform|free`);
}
