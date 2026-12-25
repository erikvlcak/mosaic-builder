import { memo } from "react";
import { rowIndent } from "./row-indent";

interface Props {
  path: string;
  name: string;
  depth: number;
  isOpenFolder: boolean;
  expanded: boolean;
  /** How many files in it are used, however deep. */
  used: number;
  /** For a folder that was just opened. */
  isHighlighted: boolean;
  onToggle: (path: string) => void;
}

export const FolderRow = memo(function FolderRow({
  path,
  name,
  depth,
  isOpenFolder,
  expanded,
  used,
  isHighlighted,
  onToggle,
}: Props): JSX.Element {
  return (
    <button
      type="button"
      className={`folder-row${isOpenFolder ? " folder-row--open" : ""}`}
      data-folder={path}
      aria-expanded={expanded}
      aria-current={isHighlighted}
      style={{ paddingLeft: rowIndent(depth) }}
      onClick={() => onToggle(path)}
    >
      <svg className="folder-row-arrow" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" />
      </svg>
      <span className="folder-row-name">{name}</span>
      {!expanded && used > 0 && <span className="tree-used">✓ {used}</span>}
    </button>
  );
});
