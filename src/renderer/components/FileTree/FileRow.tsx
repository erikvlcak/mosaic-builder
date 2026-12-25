import { memo, useRef } from "react";
import { FILES_MIME, serializeFiles } from "../../dnd/drag-payload";
import { useInView } from "../../hooks/useInView";
import type { FileActions } from "../../hooks/usePlaceableFiles";
import { usePreview } from "../../hooks/usePreview";
import type { PreviewSource, PreviewStore } from "../../image/preview-store";
import { rowIndent } from "./row-indent";

export interface FileRowProps extends PreviewSource {
  name: string;
  /** How far the row is indented; an open folder is 0. */
  depth: number;
  /** How many panels show the file. */
  used: number;
  /** For the selected panel's file, and one that was just looked up. */
  isHighlighted: boolean;
  isSelected: boolean;
  actions: FileActions;
  previews: PreviewStore;
}

/**
 * One image file. Memoized, with props that stay the same: a folder can hold
 * thousands, and most changes concern one or two of them.
 */
export const FileRow = memo(function FileRow({
  path,
  mime,
  stamp,
  name,
  depth,
  used,
  isHighlighted,
  isSelected,
  actions,
  previews,
}: FileRowProps): JSX.Element {
  const [ref, inView] = useInView<HTMLDivElement>();
  const source = { path, mime, stamp };
  // Out of view it waits for nothing, but keeps what it has: a file that can't
  // be read stays grey, and a picture is there before the row is.
  const preview =
    usePreview(previews, inView ? source : null, "small") ??
    previews.get(source, "small");
  const isUnreadable = preview.status === "failed";

  const spacePressed = useRef(false);
  function onKeyDown(e: React.KeyboardEvent): void {
    if (e.key === "Enter") {
      e.preventDefault();
      // Held down, it would fill the figure.
      if (!e.repeat) actions.place(path);
    } else if (e.key === " ") {
      e.preventDefault();
      if (!e.repeat) spacePressed.current = true;
    } else if (e.key === "Delete" || e.key === "Backspace") {
      // Not the image of the selected panel, while this file has the focus.
      e.stopPropagation();
    }
  }
  // Space selects when it is let go, as on a button. Held to pan the canvas,
  // its drag takes the focus away first, and the file stays selected.
  function onKeyUp(e: React.KeyboardEvent): void {
    if (e.key !== " " || !spacePressed.current) return;
    spacePressed.current = false;
    actions.select(path, keysOf(e));
  }

  return (
    <div
      ref={ref}
      className="file-row"
      // No `title`: the large preview shows the name (file tree, design D4).
      data-file={path}
      role="button"
      tabIndex={0}
      aria-disabled={isUnreadable}
      aria-current={isHighlighted}
      aria-pressed={isSelected && !isUnreadable}
      draggable={!isUnreadable}
      onDragStart={(e) => {
        const paths = actions.startDrag(path);
        e.dataTransfer.setData(FILES_MIME, serializeFiles(paths));
        e.dataTransfer.effectAllowed = "copy";
      }}
      onDragEnd={actions.endDrag}
      onClick={(e) => actions.select(path, keysOf(e), e.detail)}
      onDoubleClick={(e) => {
        // With a key held, these are two clicks that change the selection.
        const { range, toggle } = keysOf(e);
        if (!range && !toggle) actions.placeDoubleClicked(path);
      }}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={() => {
        spacePressed.current = false;
      }}
      style={{ paddingLeft: rowIndent(depth) }}
    >
      <span className="file-row-picture">
        {preview.status === "ready" && (
          // Or the browser drags the picture instead of the row.
          <img src={preview.url} alt="" draggable={false} />
        )}
      </span>
      <span className="file-row-name">{name}</span>
      {used > 0 && (
        <span className="tree-used">{used === 1 ? "✓" : `✓ ${used}`}</span>
      )}
    </div>
  );
});

function keysOf(e: React.MouseEvent | React.KeyboardEvent): {
  range: boolean;
  toggle: boolean;
} {
  return { range: e.shiftKey, toggle: e.metaKey || e.ctrlKey };
}
