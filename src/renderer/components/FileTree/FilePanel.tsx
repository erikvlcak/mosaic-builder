import { useRef, useState, type ReactNode } from "react";
import type { FolderMemory } from "../../folders/useFolderMemory";
import type { DocumentFolders } from "../../hooks/useDocumentFolders";
import type { PlaceableFiles } from "../../hooks/usePlaceableFiles";
import { InViewContext, createInView } from "../../hooks/useInView";
import type { PreviewSource, PreviewStore } from "../../image/preview-store";
import { pathKey } from "../../model/paths";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";
import { FileTree } from "./FileTree";
import { HoverPreview } from "./HoverPreview";
import { PanelEdge } from "./PanelEdge";
import { RecentFolders } from "./RecentFolders";

export interface FilePanelProps {
  folders: DocumentFolders;
  folderMemory: FolderMemory;
  /** `usedFiles` of the figure. */
  used: ReadonlyMap<string, number>;
  /** The selected panel's file; its row is highlighted. */
  currentFile: string | null;
  files: PlaceableFiles;
  previews: PreviewStore;
  width: number;
  onWidthChange: (width: number) => void;
  /** Below the tree, with a scrollbar of its own. */
  children: ReactNode;
}

/** The left panel: the images on disk, and those of the project. */
export function FilePanel({
  folders,
  folderMemory,
  used,
  currentFile,
  files,
  previews,
  width,
  onWidthChange,
  children,
}: FilePanelProps): JSX.Element {
  const [inView] = useState(createInView);
  const panelRef = useRef<HTMLElement>(null);
  const isActive = useDocumentActive();
  // Only here until the drag ends: the app would draw every tab with each move.
  const [draggedWidth, setDraggedWidth] = useState<number | null>(null);
  const shownWidth = draggedWidth ?? width;

  function sourceOf(path: string): PreviewSource | undefined {
    const key = pathKey(path);
    for (const row of folders.rows) {
      if (row.kind === "file" && pathKey(row.path) === key) return row;
    }
    return undefined;
  }

  return (
    <InViewContext.Provider value={inView}>
      <aside
        ref={panelRef}
        className="surface-sidebar file-panel"
        aria-label="Images"
        style={{ width: shownWidth }}
      >
        <div className="file-panel-header">
          <div className="seg split-button">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void folders.pickAndOpen()}
            >
              Open folder…
            </button>
            <RecentFolders
              recent={folderMemory.recent}
              onOpen={folders.open}
              onClear={folderMemory.clearRecent}
            />
          </div>
        </div>
        <FileTree
          folders={folders}
          used={used}
          currentFile={currentFile}
          files={files}
          previews={previews}
        />
        <div className="file-panel-below">{children}</div>
        <PanelEdge
          width={shownWidth}
          onDrag={setDraggedWidth}
          onDone={(next) => {
            setDraggedWidth(null);
            onWidthChange(next);
          }}
        />
        {isActive && (
          <HoverPreview
            panelRef={panelRef}
            sourceOf={sourceOf}
            previews={previews}
          />
        )}
      </aside>
    </InViewContext.Provider>
  );
}
