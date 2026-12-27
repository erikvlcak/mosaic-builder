import { memo, useEffect, useRef } from "react";
import type { DocumentFolders } from "../../hooks/useDocumentFolders";
import type { PlaceableFiles } from "../../hooks/usePlaceableFiles";
import type { PreviewStore } from "../../image/preview-store";
import type { OtherImage } from "../../model/other-images";
import { fileKey, pathKey } from "../../model/paths";
import { FileRow } from "./FileRow";

interface Props {
  images: readonly OtherImage[];
  /** `usedFiles` of the figure. */
  used: ReadonlyMap<string, number>;
  /** New each time a file is shown, also when it is the same one. */
  shown: DocumentFolders["shown"];
  /** The `pathKey` of `shown`: the row to scroll to and highlight. */
  shownKey: string | null;
  /** The selected panel's file. */
  currentKey: string | null;
  files: PlaceableFiles;
  previews: PreviewStore;
  /** Takes images out of the project. */
  onRemove: (imageIds: readonly string[]) => void;
}

/** The project's images that the tree can't show (file tree, design D16). */
export const OtherImages = memo(function OtherImages({
  images,
  used,
  shown,
  shownKey,
  currentKey,
  files: { selected, actions },
  previews,
  onRemove,
}: Props): JSX.Element | null {
  const listRef = useRef<HTMLUListElement>(null);
  const shownAt = images.findIndex(({ path }) => pathKey(path) === shownKey);
  useEffect(() => {
    listRef.current?.children[shownAt]?.scrollIntoView({ block: "nearest" });
  }, [shownAt, shown]);

  if (images.length === 0) return null;
  return (
    <section className="other-images" aria-label="Other images">
      <h2 className="section-heading">Other images</h2>
      <ul ref={listRef}>
        {images.map(({ path, name, mime, imageIds, stamp, realPath }) => {
          const key = pathKey(path);
          const placed = used.get(fileKey(path, realPath)) ?? 0;
          return (
            <li key={key}>
              <FileRow
                path={path}
                mime={mime}
                stamp={stamp}
                name={name}
                depth={0}
                used={placed}
                isHighlighted={key === shownKey || key === currentKey}
                isSelected={selected.has(key)}
                actions={actions}
                previews={previews}
              />
              {placed === 0 && (
                // Beside the row: a button can't hold another one.
                <button
                  type="button"
                  className="other-image-remove"
                  aria-label={`Remove ${name} from project`}
                  title="Remove from project"
                  onClick={() => onRemove(imageIds)}
                >
                  ×
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
});
