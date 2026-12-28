import type { Dispatch } from "react";
import type { CanvasZoom } from "../../hooks/useCanvasZoom";
import type { OpenMenu } from "../../hooks/useDocumentMenu";
import type { SettingsSectionId } from "../../hooks/useFigureSettings";
import type { FigureAction } from "../../model/figure-actions";
import type { ListedFile } from "../../model/used-files";
import type { FigureState } from "../../model/figure-state";
import type { StyledKind } from "../../model/own-style";
import type { CellCoord } from "../../model/merge";
import { ContextMenu } from "./ContextMenu";
import { FileMenu, FolderMenu } from "./FileMenu";
import { GutterMenu } from "./GutterMenu";
import { LetterMenu } from "./LetterMenu";
import {
  EmptyPanelMenu,
  GapMenu,
  HiddenPanelMenu,
  ImageMenu,
} from "./PanelMenus";
import { PaneMenu } from "./PaneMenu";
import { ScaleBarMenu } from "./ScaleBarMenu";
import { SeveralMenu } from "./SeveralMenu";
import { SymbolMenu } from "./SymbolMenu";
import { TextMenu } from "./TextMenu";

/** What the menus read and call. */
export interface MenuEnv {
  state: FigureState;
  dispatch: Dispatch<FigureAction>;
  zoom: Pick<CanvasZoom, "fit" | "actualSize" | "zoomIn" | "zoomOut">;
  onAddImages: () => void;
  /** null when not framing. */
  framedPanelId: string | null;
  canFrame: (panelId: string) => boolean;
  /** Whether the image can be shown: Crop and Calibrate need it. */
  hasPicture: (imageId: string) => boolean;
  onFrame: (panelId: string) => void;
  onDoneFraming: () => void;
  onCrop: (panelId: string) => void;
  onCalibrate: (imageId: string) => void;
  onAddText: (fx: number, fy: number) => void;
  onAddSymbol: (fx: number, fy: number) => void;
  /** Opens calibration first when the image has none. */
  onAddScaleBar: (panelId: string) => void;
  onBrowse: (panelId: string) => void;
  /** The Shift-clicked cells. */
  mergeSelection: readonly CellCoord[];
  onMerge: () => void;
  onUnmerge: (panelId: string) => void;
  onDuplicate: (annotationIds: readonly string[]) => void;
  onDeleteAnnotations: (annotationIds: readonly string[]) => void;
  /** Those that can be seen, letters as `letter:<panel id>`. */
  shownIds: (kind: StyledKind) => readonly string[];
  /** Selects these, and nothing else. */
  onSelectAll: (kind: StyledKind) => void;
  /** Opens Figure settings with this section in view. */
  onOpenSettings: (section: SettingsSectionId) => void;
  /** False for a file that can't be read. */
  canPlaceFile: (path: string) => boolean;
  /** Into the first empty panel, with the others when it is selected. */
  onPlaceFile: (path: string) => void;
  /** The files that a menu on this one is about: all selected, or it alone. */
  filesOfMenu: (path: string) => readonly ListedFile[];
  /** Whether it is listed under "Other images". */
  isOtherFile: (path: string) => boolean;
  /** Selects the next panel that shows one of the files. */
  onShowInFigure: (files: readonly ListedFile[]) => void;
  /** In one undo step. */
  onRemoveFiles: (
    files: readonly ListedFile[],
    from: "figure" | "project",
  ) => void;
  /** In the Finder or the File Explorer. */
  onShowOnDisk: (paths: readonly string[]) => void;
  onCloseFolder: (folder: string) => void;
}

interface Props {
  menu: OpenMenu;
  env: MenuEnv;
  onClose: () => void;
  onSettle: () => void;
}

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
      beside={menu.beside}
      label={content.label}
      hasFields={content.hasFields ?? false}
      focusFirst={menu.focusFirst ?? false}
      onClose={onClose}
      onSettle={onSettle}
    >
      {content.items}
    </ContextMenu>
  );
}

function contentFor(
  { target, fx, fy }: OpenMenu,
  env: MenuEnv,
): { label: string; hasFields?: boolean; items: JSX.Element } | null {
  switch (target.kind) {
    case "pane":
      return {
        label: "Figure",
        items: <PaneMenu zoom={env.zoom} onAddImages={env.onAddImages} />,
      };
    case "text":
    case "symbol": {
      const anno = env.state.annotations.find(
        (a) => a.id === target.annotationId,
      );
      if (anno?.kind === "text") {
        return {
          label: "Text",
          hasFields: true,
          items: <TextMenu anno={anno} env={env} />,
        };
      }
      if (anno?.kind === "symbol") {
        return {
          label: "Symbol",
          hasFields: true,
          items: <SymbolMenu anno={anno} env={env} />,
        };
      }
      return null;
    }
    case "annotations":
      return {
        label: "Annotations",
        hasFields: true,
        items: <SeveralMenu ids={target.annotationIds} env={env} />,
      };
    case "image":
      return {
        label: "Image",
        items: <ImageMenu panelId={target.panelId} fx={fx} fy={fy} env={env} />,
      };
    case "empty-panel":
      return {
        label: "Empty panel",
        items: (
          <EmptyPanelMenu panelId={target.panelId} fx={fx} fy={fy} env={env} />
        ),
      };
    case "hidden-panel":
      return {
        label: "Hidden panel",
        items: (
          <HiddenPanelMenu panelId={target.panelId} dispatch={env.dispatch} />
        ),
      };
    case "gap":
      return {
        label: "Deleted panel",
        items: (
          <GapMenu row={target.row} col={target.col} dispatch={env.dispatch} />
        ),
      };
    case "gutter":
      return {
        label: "Gutter",
        items: <GutterMenu env={env} />,
      };
    case "scalebar": {
      const anno = env.state.annotations.find(
        (a) => a.id === target.annotationId,
      );
      if (anno?.kind !== "scalebar") return null;
      return {
        label: "Scale bar",
        hasFields: true,
        items: <ScaleBarMenu anno={anno} env={env} />,
      };
    }
    case "letter":
      return {
        label: "Letter",
        hasFields: true,
        items: <LetterMenu panelId={target.panelId} env={env} />,
      };
    case "file":
    case "other-image": {
      const isOther = target.kind === "other-image";
      return {
        label: isOther ? "Other image" : "File",
        items: <FileMenu path={target.path} isOther={isOther} env={env} />,
      };
    }
    case "folder":
      return {
        label: "Folder",
        items: (
          <FolderMenu
            path={target.path}
            isOpenFolder={target.isOpenFolder}
            env={env}
          />
        ),
      };
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
}
