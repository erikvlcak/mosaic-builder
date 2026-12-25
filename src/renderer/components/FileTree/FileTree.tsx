import { memo, useEffect, useRef, useState } from "react";
import type { DocumentFolders } from "../../hooks/useDocumentFolders";
import type { PlaceableFiles } from "../../hooks/usePlaceableFiles";
import type { PreviewStore } from "../../image/preview-store";
import { isInside, pathKey } from "../../model/paths";
import { FileRow } from "./FileRow";
import { FolderRow } from "./FolderRow";
import { rowIndent } from "./row-indent";
import type { TreeRow } from "./tree-rows";

interface Props {
  folders: DocumentFolders;
  /** `usedFiles` of the figure. */
  used: ReadonlyMap<string, number>;
  /** The selected panel's file. */
  currentFile: string | null;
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
  currentFile,
  files: { selected, actions },
  previews,
}: Props): JSX.Element | null {
  const listRef = useRef<HTMLUListElement>(null);

  /** The `times` of the last `shown` that a press has ended. */
  const [endedTimes, setEndedTimes] = useState(0);
  const shownKey =
    shown === null || shown.times === endedTimes ? null : pathKey(shown.path);
  const scrolledTimes = useRef(0);
  useEffect(() => {
    if (shown === null || shownKey === null) return;
    if (scrolledTimes.current === shown.times) return;
    const at = rows.findIndex((row) => pathOf(row) === shownKey);
    const row = rows[at];
    // Its folder is still being read. A folder also waits for its content,
    // which has to be there to scroll it to the top.
    if (row === undefined) return;
    if (row.kind === "folder" && (rows[at + 1]?.depth ?? 0) <= row.depth) {
      return;
    }
    scrolledTimes.current = shown.times;
    listRef.current?.children[at]?.scrollIntoView({
      block: row.kind === "folder" ? "start" : "nearest",
    });
  }, [rows, shown, shownKey]);

  if (rows.length === 0) return null;

  const currentKey = currentFile === null ? null : pathKey(currentFile);
  const usedKeys = [...used.keys()];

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
          used={usedKeys.filter((file) => isInside(path, file)).length}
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
        used={used.get(key) ?? 0}
        isHighlighted={key === shownKey || key === currentKey}
        isSelected={selected.has(key)}
        actions={actions}
        previews={previews}
      />
    );
  }

  return (
    <ul
      ref={listRef}
      className="file-tree"
      onPointerDownCapture={() => {
        if (shown !== null) setEndedTimes(shown.times);
      }}
    >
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
