import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { FolderMemory } from "../../folders/useFolderMemory";
import type { DocumentFolders } from "../../hooks/useDocumentFolders";
import type { PlaceableFiles } from "../../hooks/usePlaceableFiles";
import { InViewContext, createInView } from "../../hooks/useInView";
import type { PreviewSource, PreviewStore } from "../../image/preview-store";
import type { LoadProgress } from "../../image/working-copy-store";
import type { MenuTarget } from "../../interaction/intents";
import type { OtherImage } from "../../model/other-images";
import { pathKey, samePath } from "../../model/paths";
import type { ListedFile } from "../../model/used-files";
import { useDocumentActive } from "../../tabs/DocumentActiveContext";
import { isMenuKey } from "../ContextMenu/menu-keys";
import { FileTree } from "./FileTree";
import { HoverPreview } from "./HoverPreview";
import { OtherImages } from "./OtherImages";
import { PanelEdge } from "./PanelEdge";
import { RecentFolders } from "./RecentFolders";

export interface FilePanelProps {
  folders: DocumentFolders;
  folderMemory: FolderMemory;
  /** `usedFiles` of the figure. */
  used: ReadonlyMap<string, number>;
  /** `usedFolders` of the figure. */
  usedFolders: ReadonlyMap<string, number>;
  others: readonly OtherImage[];
  /** The selected panel's file; its row is highlighted. */
  currentFile: string | null;
  files: PlaceableFiles;
  previews: PreviewStore;
  /** Of the pictures on the canvas; null when none is loading. */
  progress: LoadProgress | null;
  width: number;
  onWidthChange: (width: number) => void;
  onAddImages: () => void;
  onRemoveImages: (imageIds: readonly string[]) => void;
  /** At a point of the window. */
  onOpenMenu: (target: MenuTarget, x: number, y: number) => void;
}

/** The left panel: the images on disk, and those of the project. */
export function FilePanel({
  folders,
  folderMemory,
  used,
  usedFolders,
  others,
  currentFile,
  files,
  previews,
  progress,
  width,
  onWidthChange,
  onAddImages,
  onRemoveImages,
  onOpenMenu,
}: FilePanelProps): JSX.Element {
  const [inView] = useState(createInView);
  const panelRef = useRef<HTMLElement>(null);
  const isActive = useDocumentActive();
  // Only here until the drag ends: the app would draw every tab with each move.
  const [draggedWidth, setDraggedWidth] = useState<number | null>(null);
  const shownWidth = draggedWidth ?? width;

  function sourceOf(path: string): (PreviewSource & ListedFile) | undefined {
    const key = pathKey(path);
    for (const row of folders.rows) {
      if (row.kind === "file" && pathKey(row.path) === key) return row;
    }
    return others.find((image) => pathKey(image.path) === key);
  }

  const { shown } = folders;
  const shownKey = shown === null ? null : pathKey(shown.path);
  const currentKey = currentFile === null ? null : pathKey(currentFile);

  /** The menu of the row that `el` is on, if any. */
  function menuFor(
    el: EventTarget,
  ): Extract<MenuTarget, { path: string }> | null {
    const item = el instanceof Element ? el.closest("li") : null;
    const row = item?.querySelector<HTMLElement>("[data-file], [data-folder]");
    const { file, folder } = row?.dataset ?? {};
    if (file !== undefined) {
      const isOther = others.some((image) => samePath(image.path, file));
      const realPath = sourceOf(file)?.realPath;
      return {
        kind: isOther ? "other-image" : "file",
        path: file,
        ...(realPath !== undefined ? { realPath } : {}),
      };
    }
    if (folder === undefined) return null;
    const isOpenFolder = folders.folders.open.some((open) =>
      samePath(open, folder),
    );
    return { kind: "folder", path: folder, isOpenFolder };
  }
  function openMenu(e: MouseEvent | KeyboardEvent, x: number, y: number): void {
    const target = menuFor(e.target);
    if (target === null) return;
    e.preventDefault();
    // Or the menu of what is selected on the canvas opens as well.
    e.stopPropagation();
    if (target.kind !== "folder") files.actions.take(target.path);
    onOpenMenu(target, x, y);
  }

  return (
    <InViewContext.Provider value={inView}>
      <aside
        ref={panelRef}
        className="surface-sidebar file-panel"
        aria-label="Images"
        style={{ width: shownWidth }}
        onPointerDownCapture={folders.endShown}
        onContextMenu={(e) => openMenu(e, e.clientX, e.clientY)}
        onKeyDown={(e) => {
          if (!isMenuKey(e) || !(e.target instanceof Element)) return;
          const box = e.target.getBoundingClientRect();
          openMenu(e, box.left + box.width / 2, box.top + box.height / 2);
        }}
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
          <button
            type="button"
            className="btn btn-icon"
            aria-label="Add images…"
            title="Add images…"
            data-testid="add-images"
            onClick={onAddImages}
          >
            <AddImagesIcon />
          </button>
        </div>
        <FileTree
          folders={folders}
          used={used}
          usedFolders={usedFolders}
          shownKey={shownKey}
          currentKey={currentKey}
          files={files}
          previews={previews}
        />
        <OtherImages
          images={others}
          used={used}
          shown={shown}
          shownKey={shownKey}
          currentKey={currentKey}
          files={files}
          previews={previews}
          onRemove={onRemoveImages}
        />
        {/* Always mounted: screen readers announce a change inside a status
            region, not a region that arrives with its text. */}
        <div role="status" className="file-panel-progress">
          {progress && `Loading ${progress.current} of ${progress.total}…`}
        </div>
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

function AddImagesIcon(): JSX.Element {
  return (
    <svg
      className="add-images-icon"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8.5 3H3.2A1.2 1.2 0 0 0 2 4.2v7.6A1.2 1.2 0 0 0 3.2 13h8.6a1.2 1.2 0 0 0 1.2-1.2V8" />
      <path d="M2.5 11.5l3.200-3.200 2.600 2.600 1.700-1.700 2.700 2.600" />
      <path d="M12.5 1.5v4M10.5 3.5h4" />
    </svg>
  );
}
