/**
 * M6 annotation model. All coordinates are in figure-canvas px (top-left
 * origin). The user-facing `Annotation` discriminated union has 3
 * user-creatable kinds — text/symbol/scalebar; `LetterAnnotation` is a
 * derived (resolved) shape produced by `figure-derivations` from
 * `letterOverrides` + grid position, and is not directly editable.
 *
 * `AnnotationKind` includes `"letter"` so derived letters share the same
 * `BaseAnnotation` shape; the user-creatable `Annotation` union below
 * narrows to the 3 editable kinds.
 */

import type {
  OwnScaleBarStyle,
  OwnSymbolStyle,
  OwnTextStyle,
} from "./own-style";

export type AnnotationKind = "text" | "symbol" | "scalebar" | "letter"; // "letter" is derived-only — not in user-facing Annotation union

export type FillMode = "filled" | "outlined";
export type StrokeStyle = "solid" | "dashed" | "dotted";

export interface BaseAnnotation {
  /** crypto.randomUUID() */
  id: string;
  /**
   * Omit for text and symbols outside all panels, which belong to the figure.
   * With a panelId but no imageId, one lies in the panel beside its image, and
   * keeps its place in the panel. Scale bars REQUIRE panelId (calibration is
   * per-image-on-panel); letters are always per-panel.
   */
  panelId?: string;
  /**
   * When set, this annotation is bound to the image with this id and
   * follows it to whatever panel currently holds it. The relocator
   * (`followImages`) keeps `panelId` and the kind-specific
   * geometry (`x/y/w/h`/center) in sync with the bound image's current
   * panel + transform on each move/rotate/flip. If the image is unplaced
   * or removed, image-bound annotations are dropped. Letters never carry
   * an `imageId`; scale bars optionally do (their meaningful binding is
   * the calibration on the image underneath).
   */
  imageId?: string;
  /** Higher draws on top; ties broken by array index. */
  z: number;
  kind: AnnotationKind;
}

/**
 * Source-image anchor for one point of an image-bound annotation. Stored
 * as a 0..1 fraction of the image's source extent so it survives rotation,
 * flip, and resize: 0,0 is image top-left in source-pixel space, 1,1 is
 * image bottom-right. We re-project this through the panel's current
 * transform to recompute figure-px on each move.
 */
export interface ImageAnchor {
  imgU: number;
  imgV: number;
}

export interface TextAnnotation extends BaseAnnotation {
  kind: "text";
  /** figure-canvas px (top-left origin). Anchored at the text's top-left. */
  x: number;
  y: number;
  /**
   * The spot of the image that the text goes along with: the one below its
   * middle, or below its top-left where the middle lies beside the image
   * (`tiePoints`). Present iff `imageId` is set.
   */
  anchor?: ImageAnchor;
  text: string;
  /** Only what this text sets itself; see `textLook`. Never empty. */
  style?: OwnTextStyle;
}

/** Of `sizePt` and `sizePx`, for every field that sets one. */
export const TEXT_SIZE_LIMITS = { min: 4, max: 144 };
export const SYMBOL_SIZE_LIMITS = { min: 4, max: 2000 };
/** Of a scale bar, also for every field that sets one. */
export const LABEL_SIZE_LIMITS = { min: 4, max: 48 };
export const THICKNESS_LIMITS = { min: 1, max: 32 };
/** An outline of 0 would leave nothing of the symbol to see or to click. */
export const STROKE_WIDTH_LIMITS = { min: 0.5, max: 32 };

export interface SymbolAnnotation extends BaseAnnotation {
  kind: "symbol";
  /** Id into SYMBOL_LIBRARY (see src/renderer/symbols/library.ts). */
  symbolId: string;
  /** Anchor (center of the symbol) in figure-canvas px. */
  x: number;
  y: number;
  /**
   * Image-anchor for the symbol's center, in 0..1 source-image space.
   * Present iff `imageId` is set; the relocator uses it to reproject `x/y`
   * when the image moves to a new panel.
   */
  anchor?: ImageAnchor;
  /** The larger of width/height in figure-canvas px. Square hit-rect side. */
  sizePx: number;
  /** Degrees clockwise. 0 = library default orientation. */
  rotationDeg: number;
  /**
   * Drawn mirrored left to right, before it is turned, because its picture was
   * flipped. Only a symbol without `symmetry` needs it (symbols/library.ts).
   */
  mirrored?: boolean;
  /** Only what this symbol sets itself; see `symbolLook`. Never empty. */
  style?: OwnSymbolStyle;
}

// BoxAnnotation removed in spec 06 — symbols now cover the rectangle use case
// via shape-square + outlined fillMode, eliminating the redundant tool.

export interface ScaleBarAnnotation extends BaseAnnotation {
  kind: "scalebar";
  /** REQUIRED — calibration is per-image-on-panel. */
  panelId: string;
  /** Bar length in `lengthUnit`. e.g. 50, 100, 1.0. */
  lengthValue: number;
  lengthUnit: "um" | "mm" | "px";
  /** Only what this bar sets itself; see `scaleBarLook`. Never empty. */
  style?: OwnScaleBarStyle;
}

/**
 * Derived (resolved) per-panel letter label. Not user-creatable; produced
 * by `figure-derivations` from `letterOverrides` + cell position.
 */
export interface LetterAnnotation extends BaseAnnotation {
  kind: "letter";
  panelId: string;
  /** Resolved: override || cellLabel(...). */
  text: string;
}

/** User-creatable annotations. `LetterAnnotation` is derived, not in this union. */
/** A number with its unit, as the user gives it. */
export type BarLength = Pick<ScaleBarAnnotation, "lengthValue" | "lengthUnit">;

export type Annotation = TextAnnotation | SymbolAnnotation | ScaleBarAnnotation;
