import { memo, useEffect, useRef } from "react";
import type { DocumentFolders } from "../../hooks/useDocumentFolders";
import type { PlaceableFiles } from "../../hooks/usePlaceableFiles";
import type { PreviewStore } from "../../image/preview-store";
import { fileKey, pathKey } from "../../model/paths";
import { FileRow } from "./FileRow";
import { FolderRow } from "./FolderRow";
import { rowIndent } from "./row-indent";
import type { TreeRow } from "./tree-rows";

interface Props {
  folders: DocumentFolders;
  /** `usedFiles` of the figure. */
  used: ReadonlyMap<string, number>;
  /** `usedFolders` of the figure. */
  usedFolders: ReadonlyMap<string, number>;
  /** The `pathKey` of `folders.shown`. */
  shownKey: string | null;
  /** The selected panel's file. */
  currentKey: string | null;
  files: PlaceableFiles;
  previews: PreviewStore;
}

const NOTES = {
  missing: "Folder not found",
  unreadable: "This folder can't be read",
  empty: "No images here",
};

/**
 * The open folders and what is in them. A list of buttons, not an ARIA tree,
 * which would promise arrow keys (file tree, design R8).
 */
export const FileTree = memo(function FileTree({
  folders: { rows, shown, toggle, pickAndOpen },
  used,
  usedFolders,
  shownKey,
  currentKey,
  files: { selected, actions },
  previews,
}: Props): JSX.Element | null {
  const listRef = useRef<HTMLUListElement>(null);

  const scrolledTo = useRef<DocumentFolders["shown"]>(null);
  useEffect(() => {
    if (shown === null || shownKey === null) return;
    if (scrolledTo.current === shown) return;
    const at = rows.findIndex((row) => pathOf(row) === shownKey);
    const row = rows[at];
    // Its folder is still being read. A folder also waits for its content,
    // which has to be there to scroll it to the top.
    if (row === undefined) return;
    if (row.kind === "folder" && (rows[at + 1]?.depth ?? 0) <= row.depth) {
      return;
    }
    scrolledTo.current = shown;
    listRef.current?.children[at]?.scrollIntoView({
      block: row.kind === "folder" ? "start" : "nearest",
    });
  }, [rows, shown, shownKey]);

  if (rows.length === 0) return null;

  function drawRow(row: TreeRow): JSX.Element {
    if (row.kind === "note") {
      return (
        <div
          className="tree-note"
          style={{ paddingLeft: rowIndent(row.depth) }}
        >
          {NOTES[row.note]}
          {row.note === "missing" && (
            <button
              type="button"
              className="btn"
              onClick={() => void pickAndOpen(row.folder)}
            >
              Open folder…
            </button>
          )}
        </div>
      );
    }
    const { path, name, depth } = row;
    const key = pathKey(path);
    if (row.kind === "folder") {
      return (
        <FolderRow
          path={path}
          name={name}
          depth={depth}
          isOpenFolder={row.isOpenFolder}
          expanded={row.expanded}
          used={usedFolders.get(key) ?? 0}
          isHighlighted={key === shownKey}
          onToggle={toggle}
        />
      );
    }
    return (
      <FileRow
        path={path}
        mime={row.mime}
        stamp={row.stamp}
        name={name}
        depth={depth}
        used={used.get(fileKey(path, row.realPath)) ?? 0}
        isHighlighted={key === shownKey || key === currentKey}
        isSelected={selected.has(key)}
        actions={actions}
        previews={previews}
      />
    );
  }

  return (
    <ul ref={listRef} className="file-tree">
      {rows.map((row) => (
        <li key={row.kind === "note" ? `${row.folder}?` : row.path}>
          {drawRow(row)}
        </li>
      ))}
    </ul>
  );
});

function pathOf(row: TreeRow): string | null {
  return row.kind === "note" ? null : pathKey(row.path);
}
