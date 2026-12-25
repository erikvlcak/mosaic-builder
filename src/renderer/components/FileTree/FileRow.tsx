import { memo } from "react";
import { useInView } from "../../hooks/useInView";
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
  previews: PreviewStore;
}

/**
 * One image file. Memoized, with plain values as props: a folder can hold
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
  previews,
}: FileRowProps): JSX.Element {
  const [ref, inView] = useInView<HTMLDivElement>();
  const source = { path, mime, stamp };
  // Out of view it waits for nothing, but keeps what it has: a file that can't
  // be read stays grey, and a picture is there before the row is.
  const preview =
    usePreview(previews, inView ? source : null, "small") ??
    previews.get(source, "small");

  return (
    <div
      ref={ref}
      className="file-row"
      // No `title`: the large preview shows the name (file tree, design D4).
      data-file={path}
      aria-disabled={preview.status === "failed"}
      aria-current={isHighlighted}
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
