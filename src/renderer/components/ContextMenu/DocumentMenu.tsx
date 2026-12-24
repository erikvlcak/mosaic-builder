import type { Dispatch } from "react";
import type { CanvasZoom } from "../../hooks/useCanvasZoom";
import type { OpenMenu } from "../../hooks/useDocumentMenu";
import type { FigureAction } from "../../model/figure-actions";
import type { FigureState } from "../../model/figure-state";
import { ContextMenu } from "./ContextMenu";
import { PaneMenu } from "./PaneMenu";

/** What the menus read and call. */
export interface MenuEnv {
  state: FigureState;
  dispatch: Dispatch<FigureAction>;
  zoom: Pick<CanvasZoom, "fit" | "actualSize" | "zoomIn" | "zoomOut">;
  onAddImages: () => void;
}

interface Props {
  menu: OpenMenu;
  env: MenuEnv;
  onClose: () => void;
  onSettle: () => void;
}

/** The open menu of a document, with the items for its object. */
export function DocumentMenu({
  menu,
  env,
  onClose,
  onSettle,
}: Props): JSX.Element | null {
  const content = contentFor(menu, env);
  if (content === null) return null;
  return (
    <ContextMenu
      x={menu.x}
      y={menu.y}
      label={content.label}
      onClose={onClose}
      onSettle={onSettle}
    >
      {content.items}
    </ContextMenu>
  );
}

/** The menu's accessible name and its items. */
function contentFor(
  { target }: OpenMenu,
  env: MenuEnv,
): { label: string; items: JSX.Element } | null {
  switch (target.kind) {
    case "pane":
      return {
        label: "Canvas",
        items: <PaneMenu zoom={env.zoom} onAddImages={env.onAddImages} />,
      };
    case "image":
    case "empty-panel":
    case "hidden-panel":
    case "gap":
    case "gutter":
    case "text":
    case "symbol":
    case "scalebar":
    case "annotations":
    case "letter":
    case "tray-image":
      return null;
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
}
