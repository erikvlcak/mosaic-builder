import { useState, type ReactNode } from "react";
import type { DocumentFolders } from "../../hooks/useDocumentFolders";
import { InViewContext, createInView } from "../../hooks/useInView";
import type { PreviewStore } from "../../image/preview-store";
import { FileTree } from "./FileTree";

export interface FilePanelProps {
  folders: DocumentFolders;
  /** `usedFiles` of the figure. */
  used: ReadonlyMap<string, number>;
  /** The selected panel's file; its row is highlighted. */
  currentFile: string | null;
  previews: PreviewStore;
  /** Below the tree, with a scrollbar of its own. */
  children: ReactNode;
}

/** The left panel: the images on disk, and those of the project. */
export function FilePanel({
  folders,
  used,
  currentFile,
  previews,
  children,
}: FilePanelProps): JSX.Element {
  const [inView] = useState(createInView);
  return (
    <InViewContext.Provider value={inView}>
      <aside className="surface-sidebar file-panel" aria-label="Images">
        <div className="file-panel-header">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void folders.pickAndOpen()}
          >
            Open folder…
          </button>
        </div>
        <FileTree
          folders={folders}
          used={used}
          currentFile={currentFile}
          previews={previews}
        />
        <div className="file-panel-below">{children}</div>
      </aside>
    </InViewContext.Provider>
  );
}
