/**
 * Intents for the global input verbs: wheel, pointer-drag and right-click.
 *
 * The whole interaction model enforces ONE RULE: verbs are fixed, modes
 * change only the subject. Scroll always pans; ⌘/Ctrl+scroll (and pinch)
 * always zooms; drag moves the thing under the cursor; Space+drag and
 * middle-drag always pan the viewport; a right-click opens a menu. Frame mode
 * retargets the same verbs from the viewport onto the framed image —
 * position-independently.
 *
 * These unions name every possible outcome. `resolve.ts` is the only place
 * that maps inputs to them; DOM owners switch on the result and never
 * negotiate precedence among themselves.
 */

import type { ListedFile } from "../model/used-files";

export type WheelIntent =
  | "pan-view"
  | "zoom-view"
  | "pan-image"
  | "zoom-image"
  | "native";

export type PointerIntent =
  | "pan-view"
  | "frame-drag"
  | "object-drag-passthrough"
  | "native-dnd"
  | "click-through";

/**
 * What sits under the pointer, pre-classified by the DOM hit-test
 * (`hit-test.ts`). "interactive" = anything stamped `data-interactive`
 * (annotations, handles, chips, popovers…); "placed-panel" = an
 * image-bearing panel (native HTML5 drag source); "background" = empty
 * panels, holes, gutters, and the canvas margin — the pannable surface.
 */
export type PointerHit = "interactive" | "placed-panel" | "background";

export type PanelMenuKind = "image" | "empty-panel" | "hidden-panel";
export type AnnotationMenuKind = "text" | "symbol" | "scalebar";

/** The object a menu is about. */
export type MenuTarget =
  | { kind: PanelMenuKind; panelId: string }
  | { kind: "gap"; row: number; col: number }
  | { kind: "gutter" }
  | { kind: AnnotationMenuKind; annotationId: string }
  /** Letters among them as `letter:<panel id>`. */
  | { kind: "annotations"; annotationIds: readonly string[] }
  | { kind: "letter"; panelId: string }
  /** Of the file tree, and of "Other images". */
  | ({ kind: "file" | "other-image" } & ListedFile)
  | { kind: "folder"; path: string; isOpenFolder: boolean }
  | { kind: "pane" };

/** Everything at one point of the canvas; `resolveContextMenu` picks one. */
export interface MenuHits {
  annotation: { id: string; kind: AnnotationMenuKind } | null;
  letterPanelId: string | null;
  /** On the strip that resizes two rows or columns. */
  gutterStrip: boolean;
  panel: { id: string; kind: PanelMenuKind } | null;
  gap: { row: number; col: number } | null;
  inFigure: boolean;
}
