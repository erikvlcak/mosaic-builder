import { useEffect, useRef } from "react";
import type { ImageLoadStatus } from "../../image/working-copy-store";
import type { ImagePoolItem } from "../../model/pool";
import {
  DRAG_MIME,
  serializeDrag,
  type DragPayload,
} from "../../dnd/drag-payload";
import { isMenuKey } from "../ContextMenu/menu-keys";

interface Props {
  item: ImagePoolItem;
  bitmap: ImageBitmap | undefined;
  /** Why there is no bitmap; absent once there is one. */
  status?: ImageLoadStatus | undefined;
  placed: boolean;
  /** Reports tray drag start/end so the drop-ghost layer can preview. */
  onDragSourceChange?: (src: DragPayload | null) => void;
  /** Remove this image from the pool. Shown as a hover × on unplaced thumbs. */
  onRemove?: (imageId: string) => void;
  /** True when this thumbnail is the click-to-place candidate (accent ring). */
  selectedForPlace?: boolean;
  /** Click an unplaced thumbnail to arm it for click-to-place. */
  onSelectForPlace?: (imageId: string) => void;
  /** Enter on a focused unplaced thumbnail places it into the first empty panel. */
  onPlaceIntoFirstEmpty?: (imageId: string) => void;
  /** A right-click, or Shift+F10, in window coordinates. */
  onImageContextMenu?: (imageId: string, x: number, y: number) => void;
}

const SIZE = 56;

function formatSize(item: ImagePoolItem): string {
  return `${item.width}×${item.height}`;
}

export function Thumbnail({
  item,
  bitmap,
  status,
  placed,
  onDragSourceChange,
  onRemove,
  selectedForPlace = false,
  onSelectForPlace,
  onPlaceIntoFirstEmpty,
  onImageContextMenu,
}: Props): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (c === null) return;
    // Setting the size also clears the canvas, so a bitmap that went away
    // doesn't leave its picture behind.
    c.width = SIZE;
    c.height = SIZE;
    if (bitmap === undefined) return;
    const ctx = c.getContext("2d");
    if (ctx === null) return;
    // Canvas can't read CSS custom properties; resolve the token at draw time.
    // Deps stay [bitmap], so an already-rendered thumb won't repaint on a live
    // theme flip — it repaints on the next data change. Acceptable for a minor
    // chrome detail; the fallback covers an unset var.
    const thumbBg =
      getComputedStyle(document.documentElement)
        .getPropertyValue("--c-thumb-bg")
        .trim() || "#1E232B";
    ctx.fillStyle = thumbBg;
    ctx.fillRect(0, 0, SIZE, SIZE);
    const scale = Math.min(SIZE / bitmap.width, SIZE / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    ctx.drawImage(bitmap, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
  }, [bitmap]);

  // Both unplaced and placed thumbnails drag the SAME tray payload. dispatchDrop
  // routes by whether the image is already placed: unplaced → place/replace,
  // placed → move/swap (SWAP_PANELS). This is the only way to move a placed
  // image now that panels aren't draggable.
  function onDragStart(e: React.DragEvent<HTMLDivElement>): void {
    e.dataTransfer.setData(
      DRAG_MIME,
      serializeDrag({ kind: "image", imageId: item.id }),
    );
    e.dataTransfer.effectAllowed = "move";
    onDragSourceChange?.({ kind: "image", imageId: item.id });
  }
  function onDragEnd(): void {
    onDragSourceChange?.(null);
  }

  // Unplaced thumbnails double as click-to-place candidates AND keyboard
  // entry points: click arms placement, Enter places into the first empty
  // panel. Placed thumbnails are NOT click-to-place, but they ARE draggable
  // (drag onto a panel to move/swap the placed image).
  const clickable = !placed && onSelectForPlace !== undefined;

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onContextMenu={(e) => {
        e.preventDefault();
        onImageContextMenu?.(item.id, e.clientX, e.clientY);
      }}
      data-testid={`thumb-${item.id}`}
      title={`${item.filename} — ${formatSize(item)}${placed ? " (placed)" : ""}`}
      className={`thumb ${placed ? "thumb--placed" : "thumb--draggable"}${
        selectedForPlace ? " thumb--armed" : ""
      }`}
      {...(clickable
        ? {
            role: "button",
            tabIndex: 0,
            "aria-pressed": selectedForPlace,
            onClick: () => onSelectForPlace?.(item.id),
            onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onPlaceIntoFirstEmpty?.(item.id);
              } else if (e.key === " ") {
                e.preventDefault();
                onSelectForPlace?.(item.id);
              } else if (isMenuKey(e)) {
                e.preventDefault();
                // Or the menu of the canvas selection opens instead.
                e.stopPropagation();
                const box = e.currentTarget.getBoundingClientRect();
                onImageContextMenu?.(
                  item.id,
                  box.left + box.width / 2,
                  box.top + box.height / 2,
                );
              }
            },
          }
        : {})}
    >
      <div className="thumb-picture">
        <canvas
          ref={canvasRef}
          width={SIZE}
          height={SIZE}
          className="thumb-canvas"
          style={{ width: SIZE, height: SIZE }}
        />
        {status === "loading" && (
          <span className="thumb-loading" role="img" aria-label="Loading">
            ◌
          </span>
        )}
      </div>
      <div className="thumb-meta">
        <div className="thumb-name">{item.filename}</div>
        {status === "unreadable" ? (
          <div className="thumb-sub thumb-sub--error">
            Can&apos;t read this image
          </div>
        ) : (
          <div className="thumb-sub">{formatSize(item)}</div>
        )}
      </div>
      {placed && (
        <span
          className="thumb-badge"
          data-testid={`thumb-badge-${item.id}`}
          title="Placed in the figure"
          aria-label="Placed"
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M3.5 8.5l3 3 6-6.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      )}
      {onRemove !== undefined && !placed && (
        <button
          type="button"
          className="thumb-remove"
          aria-label={`Remove ${item.filename}`}
          title="Remove from tray"
          data-testid={`thumb-remove-${item.id}`}
          // Don't let the click start a drag or bubble to the thumbnail.
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            onRemove(item.id);
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}
