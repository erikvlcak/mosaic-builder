import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { basename } from "../../basename";
import { pixelLabel } from "../../export/export-options";
import { usePreview } from "../../hooks/usePreview";
import type { PreviewSource, PreviewStore } from "../../image/preview-store";

/** How long the pointer rests on a file before its preview opens. */
const OPEN_DELAY_MS = 300;
/**
 * And before an open one goes on to the next file: short enough to look at one
 * file after the other, too long for the rows a fast move only passes.
 */
const SWITCH_DELAY_MS = 100;

const MAX_PICTURE_PX = 480;
/** In a window too narrow for this beside the panel, it covers some of it. */
const MIN_ROOM_PX = 240;
const MARGIN_PX = 8;
/** Left for the name, which can take several lines, and the size. */
const TEXT_ROOM_PX = 140;

/** What ends a preview until the pointer moves again. */
const CLOSING_EVENTS = ["pointerdown", "keydown", "wheel", "scroll", "blur"];

interface Hovered {
  path: string;
  /** In window coordinates. */
  rowTop: number;
  panelRight: number;
}

interface Props {
  /** Holds the rows of the files, each with its path as `data-file`. */
  panelRef: RefObject<HTMLElement>;
  /** Undefined for a file that is no longer listed. */
  sourceOf: (path: string) => PreviewSource | undefined;
  previews: PreviewStore;
}

/**
 * The large preview of the file under the pointer (file tree, design D4). It
 * listens to the window, so only the active document may render it.
 */
export function HoverPreview({
  panelRef,
  sourceOf,
  previews,
}: Props): JSX.Element | null {
  const hovered = useHoveredFile(panelRef);
  const source = hovered === null ? undefined : sourceOf(hovered.path);
  if (hovered === null || source === undefined) return null;
  return createPortal(
    <PreviewCard
      // A new picture element, or the last file's picture shows until the next
      // one is decoded.
      key={source.path}
      hovered={hovered}
      source={source}
      previews={previews}
    />,
    document.body,
  );
}

function useHoveredFile(panelRef: RefObject<HTMLElement>): Hovered | null {
  const [hovered, setHovered] = useState<Hovered | null>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (panel === null) return;
    let restingOn: Element | null = null;
    let isOpen = false;
    let timer: number | undefined;

    function close(): void {
      window.clearTimeout(timer);
      restingOn = null;
      isOpen = false;
      setHovered(null);
    }

    // Not `pointerover`: a scroll sends it too, without the pointer moving.
    function onPointerMove(e: PointerEvent): void {
      const row =
        e.buttons === 0 && e.target instanceof Element
          ? e.target.closest<HTMLElement>("[data-file]")
          : null;
      if (row === null) {
        close();
        return;
      }
      if (row === restingOn) return;
      restingOn = row;
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => {
          isOpen = true;
          setHovered({
            path: row.dataset["file"] ?? "",
            rowTop: row.getBoundingClientRect().top,
            panelRight: panel!.getBoundingClientRect().right,
          });
        },
        isOpen ? SWITCH_DELAY_MS : OPEN_DELAY_MS,
      );
    }

    panel.addEventListener("pointermove", onPointerMove);
    panel.addEventListener("pointerleave", close);
    for (const type of CLOSING_EVENTS) {
      window.addEventListener(type, close, { capture: true, passive: true });
    }
    return () => {
      window.clearTimeout(timer);
      panel.removeEventListener("pointermove", onPointerMove);
      panel.removeEventListener("pointerleave", close);
      for (const type of CLOSING_EVENTS) {
        window.removeEventListener(type, close, { capture: true });
      }
    };
  }, [panelRef]);

  return hovered;
}

function PreviewCard({
  hovered: { rowTop, panelRight },
  source,
  previews,
}: {
  hovered: Hovered;
  source: PreviewSource;
  previews: PreviewStore;
}): JSX.Element {
  const large = usePreview(previews, source, "large");
  const small = usePreview(previews, source, "small");
  // The small one knows the original's size, so nothing moves when the large
  // one takes its place.
  const preview = large?.status === "loading" ? small : large;

  const beside = window.innerWidth - panelRight - 2 * MARGIN_PX;
  const room = Math.max(MIN_ROOM_PX, Math.min(beside, MAX_PICTURE_PX));
  return (
    <div
      className="hover-preview"
      style={{
        left: Math.min(
          panelRight + MARGIN_PX,
          window.innerWidth - MARGIN_PX - room,
        ),
        width: room,
      }}
    >
      {/* Gives way when the card needs the height, which is known only once
          its text is laid out. */}
      <div style={{ flex: `0 1 ${rowTop - MARGIN_PX}px` }} />
      <div className="hover-preview-card" role="tooltip">
        {preview?.status === "ready" && (
          <img src={preview.url} alt="" {...pictureSize(preview, room)} />
        )}
        <div className="hover-preview-name">{basename(source.path)}</div>
        {preview?.status === "ready" && (
          <div className="hover-preview-note">{pixelLabel(preview)}</div>
        )}
        {preview?.status === "failed" && (
          <div className="hover-preview-note hover-preview-note--error">
            {preview.message}
          </div>
        )}
      </div>
    </div>
  );
}

/** The whole picture, never larger than the original. */
function pictureSize(
  original: { width: number; height: number },
  room: number,
): { width: number; height: number } {
  const maxHeight = Math.min(MAX_PICTURE_PX, window.innerHeight - TEXT_ROOM_PX);
  const scale = Math.min(1, room / original.width, maxHeight / original.height);
  return {
    width: Math.max(1, Math.round(original.width * scale)),
    height: Math.max(1, Math.round(original.height * scale)),
  };
}
